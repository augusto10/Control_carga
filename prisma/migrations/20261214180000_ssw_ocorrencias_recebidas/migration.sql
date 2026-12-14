CREATE TABLE "SswOcorrenciaRecebida" (
  "id" TEXT NOT NULL,
  "carrier" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "chaveNfe" TEXT,
  "numeroNfe" TEXT NOT NULL,
  "chaveCte" TEXT,
  "numeroCte" TEXT,
  "cnpjPagador" TEXT NOT NULL,
  "cnpjTransportadora" TEXT NOT NULL,
  "codigo" TEXT NOT NULL,
  "descricao" TEXT NOT NULL,
  "dataHoraEvento" TIMESTAMPTZ(3) NOT NULL,
  "nomeRecebedor" TEXT,
  "docRecebedor" TEXT,
  "linkComprovante" TEXT,
  "imagemComprovante" TEXT,
  "payload" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SswOcorrenciaRecebida_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SswOcorrenciaRecebida_eventKey_key" ON "SswOcorrenciaRecebida"("eventKey");
CREATE INDEX "SswOcorrenciaRecebida_carrier_chaveNfe_idx" ON "SswOcorrenciaRecebida"("carrier", "chaveNfe");
CREATE INDEX "SswOcorrenciaRecebida_carrier_numeroNfe_idx" ON "SswOcorrenciaRecebida"("carrier", "numeroNfe");
CREATE INDEX "SswOcorrenciaRecebida_carrier_dataHoraEvento_idx" ON "SswOcorrenciaRecebida"("carrier", "dataHoraEvento");
