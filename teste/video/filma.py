import sys,subprocess,asyncio
from playwright.async_api import async_playwright
U='file:///home/claude/compras/teste/video/guia.html#';OUT='/home/claude/compras/public/'
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path='/usr/bin/google-chrome')
    async def um(n):
        g=await b.new_page(viewport={'width':640,'height':900}); await g.goto(U+n); await g.wait_for_timeout(500)
        if sys.argv[1]=='ver':
            for i,t in enumerate([1.5,4.6,9.1,12.2,15.2,19.1,22,25]): await g.evaluate(f'draw({t})'); await g.screenshot(path=f'/tmp/t/{n}{i}.png')
            return
        f=await asyncio.create_subprocess_exec('ffmpeg','-y','-loglevel','error','-f','image2pipe','-c:v','mjpeg','-framerate','30','-i','-','-c:v','libx264','-crf','25','-preset','medium','-pix_fmt','yuv420p','-vf','scale=in_range=pc:out_range=tv','-movflags','+faststart','-an',f'/tmp/t/{n}.tmp.mp4',stdin=subprocess.PIPE)
        for i in range(27*30):
            await g.evaluate(f'draw({i/30})'); f.stdin.write(await g.screenshot(type='jpeg',quality=92)); await f.stdin.drain()
        f.stdin.close(); assert await f.wait()==0
        subprocess.run(['mv',f'/tmp/t/{n}.tmp.mp4',OUT+f'guia-{n}.mp4'],check=True)
    await asyncio.gather(um('iphone'),um('android'))
asyncio.run(main())
