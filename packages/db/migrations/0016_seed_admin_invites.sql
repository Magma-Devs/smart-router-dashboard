ALTER TABLE invitations ALTER COLUMN created_by DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE invitations ADD COLUMN magma_account boolean DEFAULT false NOT NULL;
