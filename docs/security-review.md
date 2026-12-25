# Security review

Done by reading the code, not by penetration testing.

| Finding                                   | Fix in branch 5                              |
| ----------------------------------------- | -------------------------------------------- |
| User and profile writes had no CSRF check | CSRF middleware added                        |
| No per-client rate limit on public writes | Limits on sign-in, comments, ratings, search |
| Image metadata could expose a location    | Removed on upload, retaining JPEG rotation   |
| Server body cap blocked valid uploads     | Cap raised to the upload limit               |

Accepted risks: in-memory limits (one process), ratings can be repeated by clearing cookies, no CAPTCHA, and no image dimension limit or re-encoding.
