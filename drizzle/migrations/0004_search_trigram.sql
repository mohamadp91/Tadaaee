-- Custom SQL migration file, put your code below! --
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
CREATE INDEX "content_search_trgm_idx" ON "content" USING gin ("search_text" gin_trgm_ops);
