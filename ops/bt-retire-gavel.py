import os
import shutil
import sys

CONF = "/www/server/panel/vhost/nginx/maibot.cavingou.top.conf"
BACKUP = "/tmp/maibot.cavingou.top.conf.before-gavel-retire"

conf = open(CONF, encoding="utf-8").read()
start = conf.find("    location = /gavel {")
end = conf.find("    #PROXY-CONF-START", start)
if start < 0 or end < 0:
    raise SystemExit("gavel location block not found")

replacement = """    location = /gavel {
        return 404;
    }

    location = /gavel-ws {
        return 404;
    }

    location ^~ /gavel/ {
        return 404;
    }

"""

if not os.path.exists(BACKUP):
    shutil.copy2(CONF, BACKUP)

open(CONF, "w", encoding="utf-8").write(conf[:start] + replacement + conf[end:])
print("retired")
