"""Teste da EDIÇÃO PADRÃO (assinatura), montada com tools/build.mjs e servida com as
funções de verdade (códigos de acesso, painel e nuvem) em memória.

Uso: python3 tests/e2e/test_padrao.py [caminho/do/axe.min.js]
"""
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
AXE = Path(sys.argv[1]) if len(sys.argv) > 1 else None
CHAVE = "chave-do-painel-de-teste"
DAY_MS = 86400000
RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append(bool(cond))
    print(f"  {'ok     ' if cond else 'FALHOU '} {name}" + (f"  [{detail}]" if detail and not cond else ""))


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def run_axe(page, label):
    if not AXE:
        return
    if not page.evaluate("typeof axe !== 'undefined'"):
        page.evaluate(AXE.read_text())
    res = page.evaluate("""async () => {
        const r = await axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] });
        return r.violations.map(v => v.id + ' (' + v.nodes.length + '): ' + v.nodes.slice(0,2).map(n => n.target.join(' ')).join(' | '));
    }""")
    check(f"axe-core sem violações: {label}", not res, "; ".join(res))


def wait_until(page, js, timeout=4000):
    end = time.time() + timeout / 1000
    while time.time() < end:
        if page.evaluate(js):
            return True
        page.wait_for_timeout(50)
    return False


def main():
    out = Path(tempfile.mkdtemp(prefix="dist-padrao-"))
    subprocess.run(["node", str(ROOT / "tools" / "build.mjs"), "padrao", str(out)], check=True, stdout=subprocess.DEVNULL)
    port = free_port()
    base = f"http://127.0.0.1:{port}/"
    srv = subprocess.Popen(["node", str(ROOT / "tests" / "e2e" / "serve_edicao.mjs"), str(out), str(port), CHAVE], stdout=subprocess.DEVNULL)
    time.sleep(0.8)

    def new_page(browser, viewport=(390, 844), clock=False):
        ctx = browser.new_context(viewport={"width": viewport[0], "height": viewport[1]}, service_workers="block")
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=base.rstrip("/"))
        page = ctx.new_page()
        page.errors = []
        page.on("console", lambda m: page.errors.append(f"{m.type}: {m.text}") if m.type == "error" else None)
        page.on("pageerror", lambda e: page.errors.append(f"pageerror: {e}"))
        if clock:
            page.clock.install()
        page.goto(base)
        page.wait_for_selector("#rep-rail .sleeve")
        return page

    def expire_trial(page):
        page.evaluate("d => { const k='letra-palco:licenca:v1'; const s=JSON.parse(localStorage.getItem(k)); s.trialStart = Date.now() - d; localStorage.setItem(k, JSON.stringify(s)); }", 8 * DAY_MS)

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()

            print("\n1) Sem foto e sem nome de artista")
            page = new_page(browser)
            body = page.inner_text("body")
            check("título 'Letra Palco' e nenhuma menção à Amanda", page.title() == "Letra Palco" and "Amanda" not in body and "amanda" not in page.content().lower())
            check("sem Instagram, sem busca de letras na internet", page.locator(".instagram").count() == 0 and page.locator("#search-input").count() == 0)
            check("saudação sertaneja sem nome", page.inner_text("#greeting").strip() != "" and "{" not in page.inner_text("#greeting"))
            check("disco do Letra Palco no lugar da foto", page.is_visible(".record--marca"))
            run_axe(page, "início da edição padrão")

            print("\n2) Teste grátis e exemplos")
            check("aviso: teste grátis de 7 dias", "faltam 7 dias" in page.inner_text("#licenca-aviso"))
            check("já vem com 3 músicas de exemplo, em estilos", "3 músicas" in page.inner_text("#rep-rail .sleeve[data-id='geral']") and "1 música" in page.inner_text("#rep-rail .sleeve[data-id='modao']"))
            page.click("#rep-rail .sleeve[data-id='modao'] .sleeve-link")
            page.wait_for_selector("#rep-view:not([hidden]) .rep-songs")
            page.click(".rep-start")
            page.wait_for_selector("#stage-view:not([hidden])")
            check("exemplo abre no palco, sincronizado, com tom e crédito de exemplo",
                  page.inner_text("#stage-title") == "Moda de Fim de Tarde" and page.inner_text("#stage-tom-value") == "D"
                  and "exemplo do Letra Palco" in page.inner_text("body"))
            check("palco sem a marca AL", page.locator(".stage-mark").count() == 0 and page.locator(".stage-disc").count() == 1)
            page.click("#btn-back")
            page.wait_for_selector("#rep-view:not([hidden])")

            print("\n3) Música nova (o cantor cola a letra)")
            page.click(".rep-empty .btn-primary, .rep-add")
            page.wait_for_selector("#rep-dialog[open]")
            check("'Adicionar músicas' oferece 'Colar letra nova' (não 'Buscar')", page.locator("#rep-dialog .btn-secondary:has-text('Colar letra nova')").count() == 1)
            page.click("#rep-dialog .btn-secondary:has-text('Colar letra nova')")
            page.wait_for_selector("#paste-dialog[open]")
            page.fill("#paste-name", "Minha Música Nova")
            page.fill("#paste-text", "[00:01.00]Primeira linha\n[00:04.00]Segunda linha")
            page.click("#paste-form button[type=submit]")
            page.wait_for_selector("#stage-view:not([hidden])")
            page.click("#btn-save")
            page.wait_for_selector("#rep-dialog[open]")
            check("ao salvar, o Modão (de onde veio) já vem marcado", page.is_checked("#pick-modao"))
            page.click("#rep-dialog button[type=submit]")
            page.wait_for_timeout(250)
            page.click("#btn-back")
            page.wait_for_selector("#rep-view:not([hidden]) .rep-songs")
            check("a música nova entrou no Modão", "Minha Música Nova" in page.inner_text(".rep-songs"))
            page.goto(base)
            page.wait_for_selector("#rep-rail .sleeve")
            page.click("#open-paste")
            check("'Nova música' na tela inicial abre a janela de colar", page.is_visible("#paste-dialog"))
            page.keyboard.press("Escape")
            page.click("#go-buscar")
            page.wait_for_selector("#rep-view:not([hidden]) #rep-search")
            check("'Buscar no repertório' abre a busca dos repertórios", page.evaluate("location.hash") == "#/repertorios")
            errs = list(page.errors)
            check("sem erros no console", not errs, "; ".join(errs))
            page.context.close()

            print("\n4) Fim do teste grátis: trava até ativar")
            page = new_page(browser)
            expire_trial(page)
            page.reload()
            page.wait_for_selector("#licenca-dialog[open]")
            check("abre 'Seu teste grátis acabou', sem botão de fechar", "teste grátis acabou" in page.inner_text("#licenca-dialog") and page.locator("#licenca-dialog .btn-secondary:has-text('Agora não')").count() == 0)
            page.keyboard.press("Escape")
            check("Esc não fecha", page.evaluate("document.querySelector('#licenca-dialog').open"))
            run_axe(page, "janela de ativação")
            page.fill("#licenca-codigo", "abc")
            page.click("#licenca-dialog button[type=submit]")
            check("código incompleto: explica o formato", "16 letras e números" in page.inner_text("#licenca-erro"))
            page.fill("#licenca-codigo", "ZZZZ-ZZZZ-ZZZZ-ZZZZ")
            page.click("#licenca-dialog button[type=submit]")
            wait_until(page, "document.querySelector('#licenca-erro').textContent.length > 0")
            check("código que não existe: avisa", "não existe" in page.inner_text("#licenca-erro"))

            print("\n5) Painel do Victor")
            panel = page.context.new_page()
            panel.goto(base + "painel/")
            panel.fill("#chave", "chave-errada")
            panel.click("#login button[type=submit]")
            wait_until(panel, "document.querySelector('#login-erro').textContent.length > 0")
            check("chave errada não entra", "Chave errada" in panel.inner_text("#login-erro") and panel.is_hidden("#app"))
            panel.fill("#chave", CHAVE)
            panel.click("#login button[type=submit]")
            panel.wait_for_selector("#app:not([hidden])")
            check("chave certa entra no painel", panel.is_visible("#novo-form"))
            run_axe(panel, "painel")
            panel.fill("#novo-nome", "Maria Cantora")
            panel.fill("#novo-contato", "(14) 99999-0000")
            panel.select_option("#novo-validade", "1")
            panel.click("#novo-form button[type=submit]")
            panel.wait_for_selector("#criado:not([hidden]) .painel-codigo")
            code = panel.inner_text(".painel-codigo")
            wa = panel.get_attribute("#criado a:has-text('WhatsApp')", "href")
            check("cria o código e o link do WhatsApp com a mensagem pronta", len(code) == 19 and wa.startswith("https://wa.me/5514999990000?text=") and "Letra%20Palco" in wa, wa)
            panel.click("#criado button:has-text('Copiar mensagem')")
            copied = panel.evaluate("navigator.clipboard.readText()")
            check("'Copiar mensagem' copia código e instruções", code in copied and "letrapalco.netlify.app" in copied)
            check("aparece na lista como ativo até daqui a 1 mês", "Ativo até" in panel.inner_text(f"[data-codigo='{code}']"))

            print("\n6) Ativar no app")
            page.fill("#licenca-codigo", code.lower().replace("-", " "))
            page.click("#licenca-dialog button[type=submit]")
            page.wait_for_selector("#licenca-dialog", state="hidden")
            check("ativou: a janela fecha e o rodapé mostra o código", code[-4:] in page.inner_text("#licenca-rodape"))
            check("o aviso de teste some", page.is_hidden("#licenca-aviso"))
            page.reload()
            page.wait_for_selector("#rep-rail .sleeve")
            page.wait_for_timeout(300)
            check("depois de recarregar: continua liberado", not page.evaluate("document.querySelector('#licenca-dialog')?.open"))
            panel.reload()
            panel.wait_for_selector(f"[data-codigo='{code}']")
            check("o painel mostra 1 de 3 aparelhos", "Aparelhos: 1 de 3" in panel.inner_text(f"[data-codigo='{code}']"))

            print("\n7) Limite de aparelhos")
            outros = []
            for i in range(3):
                pg = new_page(browser)
                expire_trial(pg)
                pg.reload()
                pg.wait_for_selector("#licenca-dialog[open]")
                pg.fill("#licenca-codigo", code)
                pg.click("#licenca-dialog button[type=submit]")
                wait_until(pg, "!document.querySelector('#licenca-dialog').open || document.querySelector('#licenca-erro').textContent.length > 0")
                outros.append(pg)
            check("2º e 3º aparelhos ativam", all(not pg.evaluate("document.querySelector('#licenca-dialog').open") for pg in outros[:2]))
            check("4º aparelho é recusado, explicando o limite", "3 aparelhos" in outros[2].inner_text("#licenca-erro"))
            panel.reload()
            panel.click(f"[data-codigo='{code}'] button:has-text('Liberar aparelhos')")
            wait_until(panel, f"document.querySelector(\"[data-codigo='{code}']\").textContent.includes('Aparelhos: 0')")
            outros[2].click("#licenca-dialog button[type=submit]")
            wait_until(outros[2], "!document.querySelector('#licenca-dialog').open")
            check("depois de 'Liberar aparelhos', o 4º ativa", not outros[2].evaluate("document.querySelector('#licenca-dialog').open"))
            for pg in outros:
                pg.context.close()

            print("\n8) Cancelar no painel")
            panel.reload()
            panel.click(f"[data-codigo='{code}'] button:has-text('Cancelar')")
            check("cancelar pede confirmação", panel.locator(f"[data-codigo='{code}'] button:has-text('Confirmar cancelamento')").count() == 1)
            panel.click(f"[data-codigo='{code}'] button:has-text('Confirmar cancelamento')")
            wait_until(panel, f"document.querySelector(\"[data-codigo='{code}']\").textContent.includes('Cancelado')")
            check("aparece como cancelado", "Cancelado" in panel.inner_text(f"[data-codigo='{code}']"))
            # O app confere de novo (normalmente a cada 6 h): força tirando a data da última conferida
            page.evaluate("() => { const k='letra-palco:licenca:v1'; const s=JSON.parse(localStorage.getItem(k)); s.checkedAt = Date.now() - 7*3600000; localStorage.setItem(k, JSON.stringify(s)); }")
            page.reload()
            page.wait_for_selector("#licenca-dialog[open]")
            check("no app: 'Seu acesso foi encerrado'", "acesso foi encerrado" in page.inner_text("#licenca-dialog"))
            panel.click(f"[data-codigo='{code}'] button:has-text('Reativar')")
            wait_until(panel, f"!document.querySelector(\"[data-codigo='{code}']\").textContent.includes('Cancelado')")
            page.fill("#licenca-codigo", code)
            page.click("#licenca-dialog button[type=submit]")
            page.wait_for_selector("#licenca-dialog", state="hidden")
            check("reativado no painel: digitando o código de novo, volta a funcionar", True)
            errs = [e for e in page.errors if "404" not in e and "403" not in e]
            check("sem erros no console (fora as recusas esperadas)", not errs, "; ".join(errs))
            panel.close()
            page.context.close()

            print("\n9) Nunca trava no meio do palco")
            page = new_page(browser, clock=True)
            page.click("#rep-rail .sleeve[data-id='modao'] .sleeve-link")
            page.wait_for_selector("#rep-view:not([hidden]) .rep-start")
            page.click(".rep-start")
            page.wait_for_selector("#stage-view:not([hidden])")
            page.clock.fast_forward(8 * DAY_MS)  # o teste grátis acaba com a música aberta
            page.evaluate("window.__letraPalco.licUI.update()")
            check("com a música aberta: não abre a janela", not page.evaluate("document.querySelector('#licenca-dialog').open"))
            page.click("#btn-back")
            page.wait_for_selector("#licenca-dialog[open]")
            check("saiu do palco: aí sim pede o código", "teste grátis acabou" in page.inner_text("#licenca-dialog"))
            page.context.close()

            print("\n10) Tablet")
            page = new_page(browser, viewport=(1194, 834))
            overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
            check("tablet: nada vaza", not overflow)
            page.screenshot(path=str(Path(tempfile.gettempdir()) / "padrao-tablet.png"))
            page.context.close()
            browser.close()
    finally:
        srv.terminate()

    passed = sum(RESULTS)
    print(f"\n{passed} de {len(RESULTS)} verificações passaram.")
    sys.exit(0 if passed == len(RESULTS) else 1)


if __name__ == "__main__":
    main()
