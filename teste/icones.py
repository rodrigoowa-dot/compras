import sys
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome')
    for n in (512,192,180):
        pg=b.new_page(viewport={'width':512,'height':512},device_scale_factor=n/512)
        pg.goto('file:///home/claude/compras/teste/icone.html'); pg.screenshot(path=f'/home/claude/compras/public/icone-{n}.png')
