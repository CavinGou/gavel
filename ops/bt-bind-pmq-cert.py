import os
import shutil
import sys

PANEL = "/www/server/panel"
SITE = "pmq.cavingou.top"
LIVE = f"/etc/letsencrypt/live/{SITE}"
CERT_DIR = f"/www/server/panel/vhost/cert/{SITE}"

os.chdir(PANEL)
sys.path.insert(0, PANEL)
sys.path.insert(0, os.path.join(PANEL, "class"))

import public  # noqa: E402
import panelSite  # noqa: E402

os.makedirs(CERT_DIR, mode=0o755, exist_ok=True)
shutil.copy2(os.path.join(LIVE, "fullchain.pem"), os.path.join(CERT_DIR, "fullchain.pem"))
shutil.copy2(os.path.join(LIVE, "privkey.pem"), os.path.join(CERT_DIR, "privkey.pem"))

args = public.dict_obj()
args.siteName = SITE
args.first_domain = SITE
result = panelSite.panelSite().SetSSLConf(args)
public.serviceReload()
print(result)
