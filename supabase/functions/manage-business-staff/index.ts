import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const enc = new TextEncoder();
const ITERATIONS = 210000;
// Explicit opt-in only. Missing credentials never grant access.
const NO_PIN = "staff:no-pin:v1";
const validPin = (p: unknown): p is string => typeof p === "string" && /^\d{4}$/.test(p);
const hex = (b: Uint8Array) => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
const fromHex = (s: string) => Uint8Array.from(s.match(/.{2}/g) || [], x => parseInt(x, 16));

async function hashPin(pin: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" }, key, 256);
  return "pbkdf2_sha256$" + ITERATIONS + "$" + hex(salt) + "$" + hex(new Uint8Array(bits));
}
async function checkPin(pin: string, encoded: string) {
  const p = encoded.split("$");
  if (p.length !== 4 || p[0] !== "pbkdf2_sha256") return false;
  const iterations = Number(p[1]);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 500000) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: fromHex(p[2]), iterations, hash: "SHA-256" }, key, 256);
  const actual = new Uint8Array(bits), expected = fromHex(p[3]);
  if (actual.length !== expected.length) return false;
  let diff = 0; for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}
async function issueSession(admin: any, businessId: string, role: string, ownerId: string | null, staffId: string | null, deviceId: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const raw = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const digest = await crypto.subtle.digest("SHA-256", enc.encode(raw));
  const tokenHash = hex(new Uint8Array(digest));
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  const { error } = await admin.from("business_staff_sessions").insert({
    business_id: businessId, role, owner_user_id: ownerId, staff_id: staffId,
    device_id: deviceId, token_hash: tokenHash, expires_at: expiresAt,
  });
  if (error) throw new Error("SESSION_CREATE_FAILED");
  return { session_token: raw, expires_at: expiresAt };
}

let offlineSigningKey: CryptoKeyPair | null = null;
async function getOfflineSigningKey(admin: any): Promise<CryptoKeyPair> {
  if (offlineSigningKey) return offlineSigningKey;
  let {data: stored,error} = await admin.rpc("sama_offline_key_read");
  if(error) throw new Error("OFFLINE_KEY_READ_FAILED");
  if(!stored) {
    const generated=await crypto.subtle.generateKey({name:"ECDSA",namedCurve:"P-256"},true,["sign","verify"]);
    const privateJwk=await crypto.subtle.exportKey("jwk",generated.privateKey);
    const publicJwk=await crypto.subtle.exportKey("jwk",generated.publicKey);
    const initialized=await admin.rpc("sama_offline_key_initialize",{p_key:JSON.stringify({privateJwk,publicJwk})});
    if(initialized.error || !initialized.data) throw new Error("OFFLINE_KEY_INIT_FAILED");
    stored=initialized.data;
  }
  const keys=JSON.parse(stored);
  const privateKey=await crypto.subtle.importKey("jwk",keys.privateJwk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const publicKey=await crypto.subtle.importKey("jwk",keys.publicJwk,{name:"ECDSA",namedCurve:"P-256"},true,["verify"]);
  offlineSigningKey={privateKey,publicKey};
  return offlineSigningKey;
}
const b64url=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");
async function issueOfflineAuthorization(admin:any, entitlement:any, userId:string,businessId:string,staffId:string,deviceId:string,role:string,sid:string,requestLong=false) {
  const now=Date.now();
  const end=Date.parse(entitlement.promo?entitlement.promo_ends_at:entitlement.status==="trial"?entitlement.trial_ends_at:entitlement.current_period_end);
  const extended=requestLong===true && role==="owner" && staffId===userId &&
    entitlement.status==="active" && !entitlement.promo;
  const expires=Math.min(now+(extended?30:7)*86400000,end);
  if(!entitlement.allowed || !Number.isFinite(expires) || expires<=now) return null;
  const keys=await getOfflineSigningKey(admin);
  const payload=b64url(enc.encode(JSON.stringify({version:2,extended,role,sid,plan:String(entitlement.plan||"starter").toLowerCase(),user_id:userId,business_id:businessId,staff_id:staffId,device_id:deviceId,issued:now,expires})));
  const signature=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},keys.privateKey,enc.encode(payload));
  return {payload,signature:b64url(new Uint8Array(signature)),public_key:await crypto.subtle.exportKey("jwk",keys.publicKey)};
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anon || !service) return json({ error: "Configuration serveur incomplète." }, 500);
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Session propriétaire requise." }, 401);
    const userClient = createClient(url, anon, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: auth, error: authErr } = await userClient.auth.getUser(token);
    if (authErr || !auth.user) return json({ error: "Session invalide." }, 401);
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json();
    const businessId = body?.business_id;
    if (typeof businessId !== "string") return json({ error: "Commerce manquant." }, 400);
    const { data: membership, error: memberErr } = await admin.from("business_members")
      .select("role").eq("business_id", businessId).eq("user_id", auth.user.id).maybeSingle();
    if (memberErr || membership?.role !== "owner") return json({ error: "Accès propriétaire refusé." }, 403);

    // The authenticated shop account may check one installation before PIN unlock.
    if (body.action==="device_status") {
      if(typeof body.device_id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.device_id))
        return json({error:"Appareil invalide."},400);
      const {data: linked,error}=await admin.from("business_devices").select("revoked_at")
        .eq("business_id",businessId).eq("device_id",body.device_id).maybeSingle();
      if(error)return json({error:"Vérification indisponible."},503);
      return json({success:true,blocked:!!linked?.revoked_at});
    }

    const { data: planEntitlement, error: planError } = await admin.rpc(
      "get_subscription_entitlement",
      { p_business_id: businessId }
    );
    if (planError || !planEntitlement) {
      console.error("Staff plan lookup failed:", planError);
      return json({ error: "Vérification du forfait indisponible. Réessaie." }, 503);
    }
    const effectivePlan = String(planEntitlement.plan || "starter").toLowerCase();
    const starterPlan = effectivePlan === "starter";

    const action = body.action;
    let currentDevice:string|null=null;

    // Authentication and the profile chooser precede any staff session.
    if (!["list_staff","set_owner_pin","verify_pin","login_manager_without_pin"].includes(action)) {
      const token = body.owner_session;
      if (typeof token !== "string" || token.length !== 43)
        return json({error:"Rouvre le profil propriétaire pour accéder aux paramètres."},403);
      const digest = hex(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(token))));
      const {data: ownerSession,error: sessionError} = await admin.from("business_staff_sessions")
        .select("id,device_id").eq("token_hash",digest).eq("role","owner").eq("owner_user_id",auth.user.id)
        .eq("business_id",businessId).is("revoked_at",null).gt("expires_at",new Date().toISOString()).maybeSingle();
      if (sessionError || !ownerSession)
        return json({error:"Session propriétaire expirée ou révoquée. Rouvre ton profil."},403);
      currentDevice=ownerSession.device_id;
    }

    if (action === "set_owner_pin") {
      if (!validPin(body.pin)) return json({ error: "Le code doit contenir exactement 4 chiffres." }, 400);
      const { error } = await admin.from("business_owner_pin_credentials").insert({
        business_id: businessId, owner_user_id: auth.user.id, pin_hash: await hashPin(body.pin),
        failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
      });
      if (error?.code === "23505") return json({error:"Un PIN existe déjà. Utilise les paramètres de sécurité."},409);
      if (error) return json({ error: "Impossible d'enregistrer le code propriétaire." }, 500);
      return json({ success: true });
    }

    if (action === "change_owner_pin" || action === "remove_staff") {
      if (!validPin(body.current_pin) || (action === "change_owner_pin" && (!validPin(body.new_pin) || body.current_pin === body.new_pin))) {
        return json({ error: "Les codes PIN fournis sont invalides." }, 400);
      }
      const { data: credential, error: credentialError } = await admin.from("business_owner_pin_credentials")
        .select("pin_hash,failed_attempts,locked_until")
        .eq("business_id", businessId).eq("owner_user_id", auth.user.id).maybeSingle();
      if (credentialError) return json({ error: "Vérification du PIN impossible." }, 500);
      if (!credential) return json({ error: "Aucun PIN propriétaire n'est configuré. Configure-le lors de ta prochaine connexion." }, 409);
      if (credential.locked_until && new Date(credential.locked_until).getTime() > Date.now()) {
        return json({ error: "Trop de tentatives. Réessayez dans 15 minutes." }, 429);
      }
      const validCurrent = await checkPin(body.current_pin, credential.pin_hash);
      if (!validCurrent) {
        const attempts = (credential.failed_attempts || 0) + 1;
        const locked = attempts >= 5;
        await admin.from("business_owner_pin_credentials").update({
          failed_attempts: locked ? 0 : attempts,
          locked_until: locked ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null,
        }).eq("business_id", businessId).eq("owner_user_id", auth.user.id);
        return json({ error: locked ? "Profil propriétaire verrouillé 15 minutes." : "PIN actuel incorrect." }, 401);
      }
      if (action === "remove_staff") {
        if (typeof body.staff_id !== "string") return json({error:"Profil invalide."},400);
        const {error} = await admin.rpc("remove_team_member",{
          p_business:businessId,p_staff:body.staff_id,p_owner:auth.user.id
        });
        if (error) return json({error:"Suppression impossible. Actualisez la liste."},409);
        return json({success:true});
      }
      const { error: updateError } = await admin.from("business_owner_pin_credentials").update({
        pin_hash: await hashPin(body.new_pin),
        failed_attempts: 0,
        locked_until: null,
        updated_at: new Date().toISOString(),
      }).eq("business_id", businessId).eq("owner_user_id", auth.user.id);
      if (updateError) return json({ error: "Impossible de modifier le PIN propriétaire." }, 500);
      return json({ success: true });
    }

    if (action === "create_staff") {
      const name = String(body.full_name || "").trim(), role = body.role;
      if (!name || name.length > 100 || !["manager", "cashier", "viewer"].includes(role)) return json({ error: "Nom ou rôle invalide." }, 400);
      if (starterPlan && role !== "manager") {
        return json({ error: "Le forfait Starter autorise uniquement les espaces propriétaire et gestionnaire. Passe à Business pour ajouter un caissier ou un profil consultation.", code: "PLAN_ROLE_RESTRICTED" }, 403);
      }
      const direct = body.without_pin === true && body.pin === undefined;
      if (!direct && !validPin(body.pin)) return json({ error: "PIN à 4 chiffres requis." }, 400);
      const { data: staff, error } = await admin.from("business_staff").insert({
        business_id: businessId, full_name: name, role, created_by: auth.user.id,
      }).select("id,business_id,full_name,role,is_active,created_at").single();
      if (error || !staff) return json({ error: "Impossible de créer ce profil." }, 500);
      {
        const { error: pinErr } = await admin.from("business_staff_pin_credentials").insert({
          staff_id: staff.id, business_id: businessId, pin_hash: direct ? NO_PIN : await hashPin(body.pin),
        });
        if (pinErr) {
          await admin.from("business_staff").delete().eq("id", staff.id).eq("business_id", businessId);
          return json({ error: "Impossible de sécuriser le PIN." }, 500);
        }
      }
      return json({ success: true, staff });
    }

    if (action === "list_staff") {
      const { data, error } = await admin.from("business_staff")
        .select("id,business_id,full_name,role,is_active,created_at,updated_at")
        .eq("business_id", businessId).is("removed_at",null).order("created_at", { ascending: true });
      if (error) return json({ error: "Impossible de charger les profils." }, 500);
      const direct = await admin.from("business_staff_pin_credentials").select("staff_id")
        .eq("business_id", businessId).eq("pin_hash", NO_PIN);
      if (direct.error) return json({ error: "Profils indisponibles." }, 503);
      const ids = new Set((direct.data || []).map(row => row.staff_id));
      return json({ success: true, staff: (data || []).map(row => ({...row, without_pin: ids.has(row.id)})) });
    }

    if (action === "set_staff_pin") {
      if (typeof body.staff_id !== "string" || !validPin(body.pin)) return json({ error: "Profil ou PIN invalide." }, 400);
      const { data: staff } = await admin.from("business_staff").select("id,role,is_active").is("removed_at",null)
        .eq("id", body.staff_id).eq("business_id", businessId).maybeSingle();
      if (!staff || staff.removed_at || !staff.is_active) return json({ error: "Profil indisponible." }, 400);
      const { error } = await admin.from("business_staff_pin_credentials").upsert({
        staff_id: body.staff_id, business_id: businessId, pin_hash: await hashPin(body.pin),
        failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString(),
      }, { onConflict: "staff_id" });
      if (error) return json({ error: "Impossible de modifier le PIN." }, 500);
      const revoke = await admin.from("business_staff_sessions").update({revoked_at:new Date().toISOString()})
        .eq("business_id",businessId).eq("staff_id",body.staff_id).is("revoked_at",null);
      if(revoke.error) return json({error:"PIN enregistré. Révocation des sessions à vérifier."},503);
      return json({ success: true });
    }

    if (action === "update_staff") {
      if (typeof body.staff_id !== "string") return json({ error: "Profil invalide." }, 400);
      const { data: beforeUpdate, error: beforeErr } = await admin.from("business_staff")
        .select("id,role,is_active").eq("id", body.staff_id).eq("business_id", businessId).maybeSingle();
      if (beforeErr || !beforeUpdate) return json({ error: "Profil introuvable." }, 404);
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body.full_name === "string" && body.full_name.trim()) updates.full_name = body.full_name.trim().slice(0, 100);
      if (typeof body.is_active === "boolean") updates.is_active = body.is_active;
      if (["manager", "cashier", "viewer"].includes(body.role)) {
        if (starterPlan && body.role !== "manager") {
          return json({ error: "Le forfait Starter autorise uniquement les espaces propriétaire et gestionnaire. Passe à Business pour activer ce profil.", code: "PLAN_ROLE_RESTRICTED" }, 403);
        }
        updates.role = body.role;
      }
      if (starterPlan && body.is_active === true && beforeUpdate.role !== "manager") {
        return json({ error: "Ce profil ne peut pas être réactivé avec le forfait Starter. Passe à Business pour retrouver les espaces caissier et consultation.", code: "PLAN_ROLE_RESTRICTED" }, 403);
      }
      const { data, error } = await admin.from("business_staff").update(updates).is("removed_at",null)
        .eq("id", body.staff_id).eq("business_id", businessId)
        .select("id,business_id,full_name,role,is_active,updated_at").maybeSingle();
      if (error || !data) return json({ error: "Modification impossible." }, 500);
      // Conserver le hash PIN lors d'une désactivation pour permettre
      // une réactivation ultérieure sans réinitialisation du profil.
      // Les sessions actives sont révoquées immédiatement.
      if (!data.is_active || data.role !== beforeUpdate.role || !beforeUpdate.is_active) {
        await admin.from("business_staff_sessions").update({ revoked_at: new Date().toISOString() })
          .eq("staff_id", body.staff_id).is("revoked_at", null);
      }
      return json({ success: true, staff: data });
    }

    if (action === "login_manager_without_pin") return json({error:"PIN requis. Actualise SAMA BUSINESS."},403);

    if (action === "verify_pin") {
      const identity = body.identity;
      const direct = identity === "staff" && body.without_pin === true && body.pin === undefined;
      if ((!direct && !validPin(body.pin)) || !["owner", "staff"].includes(identity)) {
        return json({ error: "Code ou profil invalide." }, 400);
      }

      let profile: any, credential: any = null, credentialTable = "", keyColumn = "", keyValue = "";
      if (identity === "owner") {
        const { data } = await admin.from("business_owner_pin_credentials").select("*")
          .eq("business_id", businessId).eq("owner_user_id", auth.user.id).maybeSingle();
        credential = data; credentialTable = "business_owner_pin_credentials"; keyColumn = "business_id"; keyValue = businessId;
        profile = { id: auth.user.id, full_name: "Propriétaire", role: "owner" };
      } else {
        const staffId = body.staff_id;
        const { data: staff } = await admin.from("business_staff").select("id,full_name,role,is_active,removed_at")
          .eq("id", staffId).eq("business_id", businessId).maybeSingle();
        if (!staff || staff.removed_at || !staff.is_active) return json({ error: "Profil indisponible." }, 403);
        if (!["manager", "cashier", "viewer"].includes(staff.role)) return json({ error: "Profil invalide." }, 403);
        if (starterPlan && staff.role !== "manager") {
          return json({ error: "Ce profil n'est pas disponible avec le forfait Starter. Passe à Business pour y accéder.", code: "PLAN_ROLE_RESTRICTED" }, 403);
        }
        profile = { id: staff.id, full_name: staff.full_name, role: staff.role };
        const { data } = await admin.from("business_staff_pin_credentials").select("*")
          .eq("staff_id", staffId).eq("business_id", businessId).maybeSingle();
        credential = data; credentialTable = "business_staff_pin_credentials"; keyColumn = "staff_id"; keyValue = staffId;
      }

      if (!credential) return json({ error: "PIN_NOT_CONFIGURED" }, 409);
      if (credential.locked_until && new Date(credential.locked_until).getTime() > Date.now()) return json({ error: "Trop de tentatives. Réessayez dans 15 minutes." }, 429);
      if (direct !== (credential.pin_hash === NO_PIN)) return json({error:"Accès modifié. Sélectionne à nouveau le profil."},403);
      const valid = direct || await checkPin(body.pin, credential.pin_hash);
      if (!valid) {
        const attempts = (credential.failed_attempts || 0) + 1, locked = attempts >= 5;
        await admin.from(credentialTable).update({
          failed_attempts: locked ? 0 : attempts,
          locked_until: locked ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null,
        }).eq(keyColumn, keyValue);
        return json({ error: locked ? "Profil verrouillé 15 minutes." : "Code PIN incorrect." }, 401);
      }
      const deviceId = body.device_id;
      if (typeof deviceId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(deviceId)) {
        return json({ error: "Identifiant sécurisé de l'appareil invalide. Recharge l'application." }, 400);
      }
      const deviceName = String(body.device_name || "Appareil").trim().slice(0, 80) || "Appareil";
      const deviceType = ["iphone", "ipad", "android", "desktop", "unknown"].includes(body.device_type) ? body.device_type : "unknown";
      const { error: deviceError } = await admin.from("business_devices").upsert({
        business_id: businessId, device_id: deviceId, device_name: deviceName,
        device_type: deviceType, last_seen_at: new Date().toISOString()
      }, { onConflict: "business_id,device_id", ignoreDuplicates:true });
      if (deviceError) return json({ error: "Impossible d'enregistrer cet appareil sécurisé." }, 500);

      const {data: authorized,error: deviceCheck}=await admin.from("business_devices")
        .update({device_name:deviceName,device_type:deviceType,last_seen_at:new Date().toISOString()})
        .eq("business_id",businessId).eq("device_id",deviceId).is("revoked_at",null).select("id").maybeSingle();
      if(deviceCheck)return json({error:"Vérification indisponible."},503);
      if(!authorized)return json({error:"Appareil bloqué par le propriétaire.",code:"DEVICE_BLOCKED"},403);

      await admin.from(credentialTable).update({ failed_attempts: 0, locked_until: null }).eq(keyColumn, keyValue);

      const issued = await issueSession(admin, businessId, profile.role,
        profile.role === "owner" ? auth.user.id : null,
        profile.role === "owner" ? null : profile.id, deviceId);
      // An access change can commit while the PIN check or session insert is running.
      // Never return the token until the credentials and identity have been read again.
      const currentCredential=await admin.from(credentialTable).select("pin_hash,locked_until")
        .eq("business_id",businessId).eq(keyColumn,keyValue).maybeSingle();
      const identityCheck=identity==="owner"
        ? await admin.from("business_members").select("role").eq("business_id",businessId).eq("user_id",auth.user.id).maybeSingle()
        : await admin.from("business_staff").select("role,is_active,removed_at").eq("business_id",businessId).eq("id",profile.id).maybeSingle();
      if(currentCredential.error || currentCredential.data?.pin_hash!==credential.pin_hash ||
         Date.parse(currentCredential.data?.locked_until)>Date.now() || identityCheck.error ||
         identityCheck.data?.role!==profile.role ||
         (identity==="staff" && (!identityCheck.data?.is_active || identityCheck.data?.removed_at))){
        const issuedHash=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(issued.session_token))));
        await admin.from("business_staff_sessions").update({revoked_at:new Date().toISOString()})
          .eq("token_hash",issuedHash).eq("business_id",businessId);
        return json({error:"Accès modifié. Sélectionne à nouveau ton espace."},403);
      }
      let offline_authorization=null;
      try {
        const sid=JSON.parse(atob(token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).session_id;
        if(sid && !direct) offline_authorization=await issueOfflineAuthorization(admin,planEntitlement,auth.user.id,businessId,profile.id,deviceId,profile.role,sid,body.long_offline===true);
      } catch {console.error("Offline authorization unavailable");}
      return json({ success: true, profile, device_id: deviceId, ...issued, offline_authorization });
    }

    if (action === "list_devices") {
      const { data, error } = await admin.from("business_devices")
        .select("device_id,device_name,device_type,first_seen_at,last_seen_at,revoked_at")
        .eq("business_id", businessId).order("last_seen_at", { ascending: false });
      if (error) return json({ error: "Impossible de charger les appareils connectés." }, 500);
      return json({ success: true, current_device_id:currentDevice, devices: data || [] });
    }

    if (action === "revoke_device" || action === "restore_device") {
      const targetDeviceId = body.device_id;
      if (typeof targetDeviceId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetDeviceId)) {
        return json({ error: "Appareil invalide." }, 400);
      }
      if(!currentDevice||currentDevice.toLowerCase()===targetDeviceId.toLowerCase())
        return json({error:"Utilise un autre appareil autorisé."},403);
      // Database trigger closes all matching sessions in the same transaction.
      const {data: changed,error: changeError}=await admin.from("business_devices")
        .update({revoked_at:action==="revoke_device"?new Date().toISOString():null})
        .eq("business_id",businessId).eq("device_id",targetDeviceId).select("id").maybeSingle();
      if(changeError)return json({error:"Modification impossible."},500);
      if(!changed)return json({error:"Appareil introuvable."},404);
      return json({ success: true });
    }

    if (action === "revoke_profile_sessions") {
      if (typeof body.staff_id !== "string") return json({ error: "Profil invalide." }, 400);
      const { error } = await admin.from("business_staff_sessions").update({ revoked_at: new Date().toISOString() })
        .eq("business_id", businessId).eq("staff_id", body.staff_id).is("revoked_at", null);
      if (error) return json({ error: "Révocation impossible." }, 500);
      return json({ success: true });
    }

    if (action === "get_business_profile") {
      const { data, error } = await admin.from("businesses")
        .select("id,name,country_code,currency,business_type,phone,email,address,city,ninea,rccm,receipt_footer,created_at")
        .eq("id", businessId).maybeSingle();
      if (error || !data) return json({ error: "Impossible de charger les informations du commerce." }, 404);
      return json({ success: true, business: data });
    }

    if (action === "update_business_profile") {
      const allowedFields: Record<string, number> = {
        name: 120, business_type: 100, phone: 30, email: 160,
        address: 240, city: 100, ninea: 40, rccm: 40, receipt_footer: 180
      };
      const updates: Record<string, string | null> = {};
      for (const [field, maxLength] of Object.entries(allowedFields)) {
        if (Object.prototype.hasOwnProperty.call(body, field)) {
          const value = typeof body[field] === "string" ? body[field].trim() : "";
          if (field === "name" && !value) return json({ error: "Le nom du commerce est obligatoire." }, 400);
          if (value.length > maxLength) return json({ error: "Un champ dépasse la longueur autorisée." }, 400);
          updates[field] = value || null;
        }
      }
      if (updates.name === null) return json({ error: "Le nom du commerce est obligatoire." }, 400);
      if (updates.email) {
        const emailParts = updates.email.split("@");
        if (emailParts.length !== 2 || !emailParts[0] || !emailParts[1].includes(".") || emailParts[1].startsWith(".") || emailParts[1].endsWith(".")) {
          return json({ error: "L'adresse e-mail du commerce est invalide." }, 400);
        }
      }
      if (!Object.keys(updates).length) return json({ error: "Aucune modification à enregistrer." }, 400);
      const { data, error } = await admin.from("businesses").update(updates)
        .eq("id", businessId)
        .select("id,name,country_code,currency,business_type,phone,email,address,city,ninea,rccm,receipt_footer,created_at")
        .single();
      if (error || !data) return json({ error: "Impossible d'enregistrer les informations du commerce." }, 500);
      return json({ success: true, business: data });
    }

    return json({ error: "Action inconnue." }, 400);
  } catch (err) {
    console.error("manage-business-staff error", err);
    return json({ error: "Erreur serveur inattendue." }, 500);
  }
});