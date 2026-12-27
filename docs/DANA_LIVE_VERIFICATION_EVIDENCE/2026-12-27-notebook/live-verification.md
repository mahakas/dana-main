# Notebook live verification — 2026-12-27
URL: https://3000-agrhylijzbiggb44xk6clnrgou.instabox.tech

## admin stats (owner token)
{"notes":0,"folders":0,"attachments":0,"activeUsers":0,"trashedNotes":0,"revisions":0,"links":0,"notes7d":0,"notes30d":0,"edited7d":0,"activeUsers7d":0,"activeUsers30d":0}
## real student token -> /v1/admin/notebook/stats
{"type":"https://dana.example/problems/http-403","title":"دسترسی مجاز نیست","status":403,"detail":"شما عضو تیم ادمین نیستید.","instance":"/v1/admin/notebook/stats"}
## real student token -> /v1/notebook/notes
{"items":[],"limit":30,"offset":0}
## no token -> /v1/admin/notebook/stats
{"type":"https://dana.example/problems/http-401","title":"احراز هویت نامعتبر","status":401,"detail":"توکن معتبر نیست یا نشست منقضی شده است.","instance":"/v1/admin/notebook/stats"}
## page status codes
/login                   200
/a/notebook              200
/admin?tab=notebook      200
