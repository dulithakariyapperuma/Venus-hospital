-- Adds the social profile URLs shown in the top bar.
-- Run once against the existing database:
--   mysql -u <db_user> -p <db_name> < server/migrations/001-social-links.sql
--
-- Before this, the top-bar icons were hardcoded to facebook.com / youtube.com /
-- linkedin.com. They are now driven by these columns and are hidden entirely
-- until real profile URLs are saved in the admin panel.

ALTER TABLE site_settings
  ADD COLUMN IF NOT EXISTS facebook_url VARCHAR(500) DEFAULT '',
  ADD COLUMN IF NOT EXISTS youtube_url  VARCHAR(500) DEFAULT '',
  ADD COLUMN IF NOT EXISTS linkedin_url VARCHAR(500) DEFAULT '';
