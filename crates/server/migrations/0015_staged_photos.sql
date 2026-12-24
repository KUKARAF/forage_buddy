-- Photos uploaded before their sighting exists. The "new sighting" screen
-- uploads each photo as soon as it is picked; creating the sighting then
-- moves these rows into `photos` (same id, same file). Rows that are never
-- claimed are purged after a day. Owned by the `photos` module.

CREATE TABLE staged_photos (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id),
    file_path  TEXT NOT NULL,     -- relative to FORAGEBUDDY_PHOTO_DIR
    width      INTEGER NOT NULL,
    height     INTEGER NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX idx_staged_photos_created ON staged_photos(created_at);
