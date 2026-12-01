from PIL import Image, ImageDraw, ImageFont
from pathlib import Path

base = Path(r"D:\workspace\gavel\verify-ui")
shots = [
    ("mobile-home.png", "1. 主页 / 账号"),
    ("mobile-book.png", "2. 藏品图鉴"),
    ("mobile-warehouse.png", "3. 藏品仓库"),
    ("mobile-venues.png", "4. 会场大厅"),
    ("mobile-waiting.png", "5. 等待房"),
    ("mobile-playing.png", "6. 对局页"),
    ("mobile-instrument-modal.png", "7. 仪器弹窗"),
    ("mobile-bid-modal.png", "8. 出价弹窗"),
    ("mobile-settlement.png", "9. 结算弹窗"),
]
thumb_w = 408
thumb_h = round(375 * thumb_w / 817)
label_h = 30
cols = 3
rows = 3
gap = 14
pad = 18
W = pad * 2 + cols * thumb_w + (cols - 1) * gap
H = pad * 2 + 44 + rows * (thumb_h + label_h) + (rows - 1) * gap + 20
canvas = Image.new("RGB", (W, H), "#0e0d12")
draw = ImageDraw.Draw(canvas)
try:
    title_font = ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc", 22)
    label_font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 15)
except Exception:
    title_font = ImageFont.load_default()
    label_font = ImageFont.load_default()
draw.text((pad, pad), "即刻落槌 · 手机横屏 817×375 页面与弹窗审计", fill="#ffc94d", font=title_font)
y0 = pad + 44
for i, (name, label) in enumerate(shots):
    r, c = divmod(i, cols)
    x = pad + c * (thumb_w + gap)
    y = y0 + r * (thumb_h + label_h + gap)
    img = Image.open(base / name).convert("RGB").resize((thumb_w, thumb_h), Image.LANCZOS)
    canvas.paste(img, (x, y))
    draw.rectangle([x, y, x + thumb_w - 1, y + thumb_h + label_h], outline="#3b3747")
    draw.text((x + 8, y + thumb_h + 6), label, fill="#f5f2ff", font=label_font)
out = base / "mobile-audit-contact.png"
canvas.save(out)
print(out, canvas.size)
