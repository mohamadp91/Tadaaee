# Performance review

Indexes were chosen from the queries in the code. No load test or query plan has been run.

- Public lists and moderation use keyset pagination with matching indexes.
- Search uses a PostgreSQL trigram index.
- Rating averages are computed per request.
- Images are served through the app; consider a CDN or S3 if traffic grows.

Before release: load realistic data and run `EXPLAIN ANALYZE` on the public list, search and comment queries.
