-- Permissions used exclusively by the server-side sama-data-gateway Edge Function.
-- The browser never receives the service_role key. The gateway validates the
-- custom staff session, business membership, and action/role allowlist before
-- making these queries. Keep this list limited to tables used by the gateway.

GRANT SELECT ON TABLE
  public.business_members,
  public.business_staff,
  public.business_staff_sessions,
  public.businesses,
  public.products,
  public.categories,
  public.sales,
  public.sale_items,
  public.expenses,
  public.cash_registers,
  public.daily_reports,
  public.report_delivery_settings,
  public.weekly_reports,
  public.weekly_report_recipients,
  public.customers,
  public.suppliers,
  public.stock_movements
TO service_role;

GRANT UPDATE ON TABLE public.business_staff_sessions TO service_role;
GRANT INSERT, UPDATE ON TABLE public.products TO service_role;
GRANT INSERT, UPDATE, DELETE ON TABLE public.categories TO service_role;
GRANT INSERT, UPDATE ON TABLE public.report_delivery_settings TO service_role;
GRANT INSERT, UPDATE, DELETE ON TABLE public.weekly_report_recipients TO service_role;
GRANT INSERT, UPDATE, DELETE ON TABLE public.customers, public.suppliers TO service_role;
