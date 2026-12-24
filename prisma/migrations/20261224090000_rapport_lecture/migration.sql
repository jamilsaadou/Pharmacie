CREATE TABLE "RapportLecture" (
  "id" TEXT PRIMARY KEY,
  "configurationId" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "periodique" BOOLEAN NOT NULL,
  "debut" TIMESTAMP(3) NOT NULL,
  "fin" TIMESTAMP(3) NOT NULL,
  "genereePar" TEXT NOT NULL,
  "donnees" JSONB NOT NULL,
  "dateCreation" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "RapportLecture_configurationId_type_fin_idx" ON "RapportLecture"("configurationId","type","fin");
