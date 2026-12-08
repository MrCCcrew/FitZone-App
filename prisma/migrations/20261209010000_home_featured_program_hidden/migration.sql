-- Program show/hide switch and "featured on the home page" for memberships. Existing rows: not hidden, not featured.
ALTER TABLE `Membership`
  ADD COLUMN `programHidden` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `showOnHome` BOOLEAN NOT NULL DEFAULT false;
