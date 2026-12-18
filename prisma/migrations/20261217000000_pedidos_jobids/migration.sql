-- jobId (ponteiro único) vira jobIds: ledger de todos os jobs da separação.
-- O vínculo exato job→linha é reforçado pelo `pedidosId` dentro do payload do Job
-- (banco de automação — cross-DB não permite FK).
ALTER TABLE "Pedidos" ADD COLUMN "jobIds" TEXT[] NOT NULL DEFAULT '{}';
UPDATE "Pedidos" SET "jobIds" = ARRAY["jobId"] WHERE "jobId" IS NOT NULL;
ALTER TABLE "Pedidos" DROP COLUMN "jobId";

CREATE INDEX IF NOT EXISTS "Pedidos_jobIds_idx"
  ON "Pedidos" USING GIN ("jobIds");
