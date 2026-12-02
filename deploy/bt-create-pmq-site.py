import json
import os
import sys

PANEL = "/www/server/panel"
DOMAIN = "pmq.cavingou.top"
SITE_PATH = "/www/wwwroot/pmq.cavingou.top"

os.chdir(PANEL)
sys.path.insert(0, PANEL)
sys.path.insert(0, os.path.join(PANEL, "class"))

import public  # noqa: E402
import panelSite  # noqa: E402

existing = public.M("sites").where("name=?", (DOMAIN,)).find()
if existing:
    print(json.dumps({"ok": True, "existing": True, "site": existing}, ensure_ascii=False))
    raise SystemExit(0)

args = public.dict_obj()
args.webname = json.dumps({
    "domain": DOMAIN,
    "domainlist": [DOMAIN],
    "count": 0,
})
args.path = SITE_PATH
args.ps = "即刻落槌"
args.type_id = "0"
args.port = "80"
args.ftp = "false"
args.sql = "false"
args.version = "00"
args.project_type = "PHP"
args.deploy_type = ""

result = panelSite.panelSite().AddSite(args)
print(json.dumps(result, ensure_ascii=False))
