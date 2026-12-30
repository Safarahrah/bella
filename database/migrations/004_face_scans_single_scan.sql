-- ============================================================
-- 004 - Une seule photo de visage par compte + stockage chiffré en base
-- ------------------------------------------------------------
-- 1) Les octets chiffrés des photos sont stockés dans files.enc_data (bytea)
--    afin de fonctionner sur un système de fichiers éphémère / en lecture seule
--    (Vercel). La lecture retombe sur le disque pour les fichiers déjà existants.
-- 2) Un compte ne conserve qu'un seul scan visage : le plus récent est gardé
--    avant de poser la contrainte unique sur face_scans(user_id).
-- ============================================================

ALTER TABLE files ADD COLUMN IF NOT EXISTS enc_data bytea;

-- Déduplication : conserve le scan le plus récent (captured_at, puis created_at, puis id).
DELETE FROM face_scans fs
USING face_scans newer
WHERE fs.user_id = newer.user_id
  AND (
    newer.captured_at > fs.captured_at
    OR (newer.captured_at = fs.captured_at AND newer.created_at > fs.created_at)
    OR (newer.captured_at = fs.captured_at AND newer.created_at = fs.created_at AND newer.id > fs.id)
  );

-- Métadonnées des fichiers de scan visage devenus orphelins (les scans supprimés ci-dessus
-- ne les référencent plus). Les octets chiffrés correspondants sont supprimés avec la ligne.
DELETE FROM files f
WHERE f.kind IN ('face_photo', 'face_thumb')
  AND NOT EXISTS (
    SELECT 1 FROM face_scans s WHERE s.image_file_id = f.id OR s.thumb_file_id = f.id
  );

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'face_scans_user_id_unique'
      AND conrelid = 'face_scans'::regclass
  ) THEN
    ALTER TABLE face_scans ADD CONSTRAINT face_scans_user_id_unique UNIQUE (user_id);
  END IF;
END
$$;
