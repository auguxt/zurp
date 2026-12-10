import asyncio, base64
from playwright.async_api import async_playwright
D = "/home/user/zurp-extension/icons/"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for size, src in [(128, "icon.svg"), (48, "icon.svg"), (32, "icon-small.svg"), (16, "icon-small.svg")]:
            svg = open(D + "src/" + src).read()
            pg = await b.new_page(viewport={"width": size, "height": size}, device_scale_factor=1)
            await pg.set_content(f'<html><body style="margin:0;background:transparent"><img style="width:{size}px;height:{size}px;display:block" src="data:image/svg+xml;base64,{base64.b64encode(svg.encode()).decode()}"></body></html>')
            await pg.screenshot(path=f"{D}icon{size}.png", omit_background=True)
        # preview sheet
        pg = await b.new_page(viewport={"width": 520, "height": 200})
        imgs = "".join(f'<img src="file://{D}icon{s}.png" style="margin:12px;width:{s}px;height:{s}px">' for s in (128, 48, 32, 16))
        await pg.set_content(f'<body style="margin:0;display:flex;align-items:center;background:linear-gradient(90deg,#fff 50%,#1f1f23 50%)">{imgs}<img src="file://{D}icon48.png" style="margin:12px"><img src="file://{D}icon16.png" style="margin:12px"></body>')
        await pg.goto("about:blank")
        await b.close()
asyncio.run(main())
print("ok")
