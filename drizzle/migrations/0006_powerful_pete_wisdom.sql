ALTER TABLE "content" ADD COLUMN "post_type" varchar(16);
--> statement-breakpoint
UPDATE "content" SET "post_type" = CASE WHEN "type" = 'poem' THEN 'shabahang' ELSE 'others' END;
--> statement-breakpoint
ALTER TABLE "content" ALTER COLUMN "post_type" SET NOT NULL;
--> statement-breakpoint
CREATE INDEX "content_post_type_idx" ON "content" USING btree ("post_type","status","published_at","id");
--> statement-breakpoint
ALTER TABLE "content" ADD CONSTRAINT "content_post_type_valid" CHECK ("content"."post_type" in ('shabzi', 'ravi', 'daricheh', 'hezartu', 'panjareh', 'qafaseh', 'shabahang', 'karaneh', 'others'));
--> statement-breakpoint
ALTER TABLE "content" ADD CONSTRAINT "content_post_type_body" CHECK (("content"."post_type" = 'shabahang') = ("content"."type" = 'poem'));
