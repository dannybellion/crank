-- After schema.sql, only for the old single-user database. Re-running does
-- not overwrite edits. Leave the original tables and R2 objects intact.
INSERT OR IGNORE INTO plans SELECT 'original',version,data FROM plan WHERE id=1;
INSERT OR IGNORE INTO recordings
  SELECT 'original',id,summary,status,started,1 FROM rides;
