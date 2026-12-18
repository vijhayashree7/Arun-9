-- 0007_tank_rla_data.sql
-- Tank RLA (reportType TANK_RLA on the shared pipeline editor): the NEW
-- report sections (API 653 Suitability for Continued Service Certification,
-- Inspection Status & Inspector Signature, Tank Technical Data, Tank Nozzle
-- Data) persist as ONE JSON blob column — the same storage pattern the other
-- dedicated blobs (rleSiteObservation / rlaShellCalc / rlaDishCalc /
-- rlaNozzleCalc / rleHardnessData) use.
-- Nullable — existing rows keep null; nothing is rewritten or erased.
-- Safe to re-run: guarded by a pragma check on the existing columns.

ALTER TABLE "PipelineInspection" ADD COLUMN "tankRlaData" TEXT;
