ALTER TABLE "users" ADD COLUMN "first_name" varchar(60);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_name" varchar(60);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone" varchar(20);--> statement-breakpoint
ALTER TABLE "content" ADD COLUMN "text_author" varchar(100);--> statement-breakpoint
ALTER TABLE "content" ADD COLUMN "seo_title" varchar(100);--> statement-breakpoint
ALTER TABLE "content" ADD COLUMN "seo_description" varchar(200);--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "status" varchar(8) DEFAULT 'ready' NOT NULL;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "caption" varchar(500);--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "credit" varchar(200);--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "duration_sec" integer;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "pages" integer;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "poster_id" uuid;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "transcript" text;