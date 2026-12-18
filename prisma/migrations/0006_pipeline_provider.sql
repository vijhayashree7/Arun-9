-- 0006_pipeline_provider.sql
-- Tank RLA Provider on the shared pipeline editor (reportType TANK_RLA):
-- 1. PipelineInspection.providerId — the provider selected for a Tank RLA
--    report (report-level column so the PDF/Word generators join it
--    server-side). The SAME admin-managed Provider table the Tank RLA
--    Report Details dropdown reads — adding / editing / removing a provider
--    in the admin panel updates the Tank RLA dropdown immediately.
--    onDelete: SetNull — deleting a provider never touches saved reports.
-- Safe to re-run: guarded by pragma checks in the apply script.

ALTER TABLE "PipelineInspection" ADD COLUMN "providerId" TEXT;
CREATE INDEX IF NOT EXISTS "PipelineInspection_providerId_idx" ON "PipelineInspection"("providerId");
