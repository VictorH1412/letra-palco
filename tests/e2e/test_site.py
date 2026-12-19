"""Teste completo no navegador (Chromium + Playwright).

O LRCLIB é simulado com respostas no formato real (veja tests/fixtures/lrclib.mjs):
ids, nomes, durações, quais versões têm tempos e a estrutura das letras vieram da
API de verdade; o texto das letras foi trocado por palavras inventadas.

Uso:
    pip install playwright && python -m playwright install chromium
    python3 tests/e2e/test_site.py            (gera capturas de tela em tests/e2e/screens/)
"""
import json
import re
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
SCREENS = ROOT / "tests" / "e2e" / "screens"
SCREENS.mkdir(exist_ok=True)
AXE = Path(sys.argv[1]) if len(sys.argv) > 1 else None  # caminho opcional do axe.min.js

FX = json.loads(subprocess.check_output(["node", "tests/e2e/dump-fixtures.mjs"], cwd=ROOT))
RESULTS = []


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond), detail))
    print(("  ok      " if cond else "  FALHOU  ") + name + (f"  [{detail}]" if detail else ""))


# ------------------------------------------------------------------ servidor local
def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


PORT = free_port()
server = subprocess.Popen([sys.executable, str(ROOT / "tests/e2e/serve.py"), str(PORT)],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(0.8)
BASE = f"http://127.0.0.1:{PORT}/"


# ------------------------------------------------------------------ LRCLIB simulado
class FakeLrclib:
    def __init__(self):
        self.searches = []
        self.gets = []
        self.headers = []
        self.busy_left = 0
        self.offline = False

    def __call__(self, route, request):
        url = request.url
        self.headers.append(request.headers)
        cors = {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Expose-Headers": "Retry-After",
            "Content-Type": "application/json",
        }
        if self.offline:
            return route.abort("internetdisconnected")
        if "/api/search" in url:
            q = re.search(r"q=([^&]*)", url).group(1).lower()
            self.searches.append(q)
            if "ocupado" in q and self.busy_left > 0:
                self.busy_left -= 1
                return route.fulfill(status=503, headers={**cors, "Retry-After": "1"},
                                     body=json.dumps({"message": "The server is busy, please retry in a moment", "name": "ServerOverloaded", "statusCode": 503}))
            if "erro" in q:
                return route.fulfill(status=500, headers=cors, body=json.dumps({"message": "x", "name": "UnknownError", "statusCode": 500}))
            body = FX["evidencias"] if "evid" in q or "ocupado" in q else FX["aquarela"] if "aquarela" in q else FX["trem"] if "trem" in q else []
            return route.fulfill(status=200, headers=cors, body=json.dumps(body))
        if "/api/get/" in url:
            i = url.rsplit("/", 1)[1]
            self.gets.append(i)
            if i in FX["byId"]:
                return route.fulfill(status=200, headers=cors, body=json.dumps(FX["byId"][i]))
            return route.fulfill(status=404, headers=cors, body=json.dumps({"message": "Failed to find specified track", "name": "TrackNotFound", "statusCode": 404}))
        return route.fulfill(status=404, headers=cors, body="{}")


def new_page(browser, *, viewport=(1366, 768), reduced=False, clock=False, wake=True, sw=False, splash=False, **ctx):
    # sw=False: bloqueia o service worker nos testes comuns; a seção "sem internet" liga ele.
    context = browser.new_context(viewport={"width": viewport[0], "height": viewport[1]},
                                  reduced_motion="reduce" if reduced else "no-preference",
                                  service_workers="allow" if sw else "block", **ctx)
    if wake:  # o Chrome de verdade libera sozinho com a página visível; o Chrome sem tela precisa disto
        context.grant_permissions(["screen-wake-lock"], origin=BASE.rstrip("/"))
    if not splash:  # a abertura com o logo tem teste próprio; nos outros, já entra direto
        context.add_init_script("try { sessionStorage.setItem('letra-palco:abertura', '1') } catch (e) {}")
    page = context.new_page()
    page.errors = []
    page.on("console", lambda m: page.errors.append(f"{m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: page.errors.append(f"pageerror: {e}"))
    fake = FakeLrclib()
    context.route("https://lrclib.net/**", fake)  # no contexto: pega também o que passar pelo service worker
    page.fake = fake
    if clock:
        page.clock.install()
    page.goto(BASE)
    return page


def search(page, text, *, clock=False):
    before = len(page.fake.searches)
    page.fill("#search-input", text)
    if clock:
        page.clock.run_for(350)
    else:
        page.wait_for_timeout(350)
    for _ in range(50):  # espera a busca chegar ao LRCLIB simulado
        if len(page.fake.searches) > before or page.fake.offline:
            break
        page.wait_for_timeout(50)
    page.wait_for_selector("#search-status:not(.is-loading)", timeout=5000)


def new_device_page(p, browser, device, *, sw=True):
    """Página simulando um tablet (tamanho, toque e navegador de tablet)."""
    d = {k: v for k, v in p.devices[device].items() if k != "default_browser_type"}
    context = browser.new_context(**d, service_workers="allow" if sw else "block")
    context.grant_permissions(["screen-wake-lock"], origin=BASE.rstrip("/"))
    context.add_init_script("try { sessionStorage.setItem('letra-palco:abertura', '1') } catch (e) {}")
    page = context.new_page()
    page.errors = []
    page.on("console", lambda m: page.errors.append(f"{m.type}: {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: page.errors.append(f"pageerror: {e}"))
    fake = FakeLrclib()
    context.route("https://lrclib.net/**", fake)
    page.fake = fake
    page.goto(BASE)
    return page


def setlist_titles(page):
    """Títulos de um repertório aberto na tela (página #/repertorios/...)."""
    return page.eval_on_selector_all(".rep-songs .song-title", "els => els.map(e => e.textContent)")


def open_rep(page, rid="geral"):
    """Abre a página de um repertório (Geral por padrão) e espera desenhar."""
    page.evaluate("h => { location.hash = h }", f"#/repertorios/{rid}")
    page.wait_for_selector("#rep-view:not([hidden]) #rep-title")
    page.wait_for_timeout(120)


def location_hash(page):
    return page.evaluate("location.hash")


def save_dialog(page, lists=()):
    """Janela 'Salvar música': marca os estilos pedidos e confirma."""
    page.wait_for_selector("#rep-dialog[open]")
    for rid in lists:
        page.click(f"label[for='pick-{rid}']")
    page.click("#rep-dialog button[type=submit]")
    page.wait_for_selector("#rep-dialog", state="hidden")
    page.wait_for_timeout(150)  # o "close" da janela chega numa tarefa seguinte


def state(page):
    return page.evaluate("window.__letraPalco.stage.debug()")


def current_index(page):
    return page.evaluate("[...document.querySelectorAll('#lyrics .line')].findIndex(l => l.classList.contains('is-current'))")


def run_axe(page, label):
    if not AXE:
        return
    # page.evaluate roda pelo protocolo do navegador, então a CSP do site não bloqueia o axe.
    if not page.evaluate("typeof axe !== 'undefined'"):
        page.evaluate(AXE.read_text())
    res = page.evaluate("""async () => {
        const r = await axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'] });
        return r.violations.map(v => v.id + ' (' + v.nodes.length + '): ' + v.nodes.slice(0,2).map(n => n.target.join(' ')).join(' | '));
    }""")
    check(f"axe-core sem violações: {label}", not res, "; ".join(res))


# ======================================================================= TESTES
def main():
  with sync_playwright() as p:
      browser = p.chromium.launch()

      print("\n1) Busca — Evidências (letra sincronizada)")
      page = new_page(browser, clock=True)
      check("página em pt-BR", page.get_attribute("html", "lang") == "pt-BR")
      run_axe(page, "busca vazia")
      page.click("#search-input")
      page.keyboard.type("evidencias", delay=40)  # digitando rápido
      page.clock.run_for(350)
      page.wait_for_selector(".result")
      check("espera 300 ms: digitar 'evidencias' gera 1 busca só", len(page.fake.searches) == 1, str(page.fake.searches))
      hdr = page.fake.headers[-1]
      check("envia o header Lrclib-Client", hdr.get("lrclib-client", "").startswith("Letra Palco v"), hdr.get("lrclib-client"))
      badges = page.eval_on_selector_all(".result .badge", "els => els.map(e => e.textContent.trim())")
      first_plain = badges.index("só texto") if "só texto" in badges else -1
      check("sincronizadas aparecem primeiro", first_plain > 0 and all(b == "só texto" for b in badges[first_plain:]), str(badges))
      check("versões repetidas removidas (10 → 8)", len(badges) == 8, str(len(badges)))
      check("status com contagem", "8 resultados · 7 sincronizados" in page.inner_text("#search-status"))
      page.screenshot(path=str(SCREENS / "01-busca-resultados.png"))
      run_axe(page, "resultados")

      page.keyboard.press("ArrowDown")
      check("↓ no campo leva ao primeiro resultado", page.evaluate("document.activeElement.classList.contains('result')"))
      page.keyboard.press("Enter")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("escolher usa /api/get/{id}", page.fake.gets == ["14962324"], str(page.fake.gets))
      check("título no modo palco", page.inner_text("#stage-title") == "Evidências")
      check("crédito 'Letras: LRCLIB' visível", page.is_visible("#transport-synced [data-credit]") and page.inner_text("#transport-synced [data-credit]") == "Letras: LRCLIB")
      check("53 linhas desenhadas", page.locator("#lyrics .line").count() == 53)
      check("antes de iniciar: nenhuma linha atual, botão 'Iniciar'", current_index(page) == -1 and page.inner_text("#btn-play") == "Iniciar")
      check("mostra 'Começa em 13 s' na introdução", page.inner_text("#next-in") == "Começa em 13 s", page.inner_text("#next-in"))
      run_axe(page, "modo palco")

      print("\n2) Cronômetro, sincronia e navegação")
      page.click("#btn-play")
      page.clock.run_for(12_400)  # 12,4 s → primeira linha (00:12.28)
      check("aos 12,4 s a linha 1 está em destaque", current_index(page) == 0, str(current_index(page)))
      page.clock.run_for(18_500)  # 30,9 s → linha 5 (00:30.53)
      check("aos 30,9 s a linha 5 está em destaque", current_index(page) == 4, str(current_index(page)))
      page.clock.run_for(600)
      vp = page.locator("#lyrics-viewport").bounding_box()
      cur = page.locator("#lyrics .line.is-current").bounding_box()
      center = (cur["y"] + cur["height"] / 2 - vp["y"]) / vp["height"]
      check("linha atual centralizada a ~38% da altura", abs(center - 0.38) < 0.04, f"{center:.3f}")
      styles = page.evaluate("""() => {
          const ls = [...document.querySelectorAll('#lyrics .line')];
          const c = getComputedStyle(ls[4]), n = getComputedStyle(ls[5]), pa = getComputedStyle(ls[2]);
          return { cw: c.fontWeight, nw: n.fontWeight, ct: c.transform, nt: n.transform, cc: c.color, pc: pa.color, nc: n.color };
      }""")
      check("linha atual mais grossa (800 x 550)", styles["cw"] == "800" and styles["nw"] == "550", str(styles))
      check("linha atual maior (sem escala; outras a 80%)", styles["ct"] == "none" and "0.8" in styles["nt"], f"{styles['ct']} / {styles['nt']}")
      check("cores: dourado / anteriores esmaecidas / próximas claras",
            styles["cc"] == "rgb(232, 190, 79)" and styles["pc"] == "rgb(154, 154, 154)" and styles["nc"] == "rgb(237, 237, 237)", str(styles))
      page.screenshot(path=str(SCREENS / "02-palco-notebook.png"))

      page.click("#btn-sync-plus")
      check("+0,5 s mostra 'Sincronia +0,5 s'", page.inner_text("#sync-offset") == "+0,5 s")
      page.click("#btn-sync-minus")
      page.click("#btn-sync-minus")
      check("−0,5 s duas vezes mostra '−0,5 s'", page.inner_text("#sync-offset") == "−0,5 s")
      page.click("#btn-sync-plus")

      page.locator("#btn-sync-plus").focus()
      page.keyboard.press("Space")
      check("Espaço pausa (mesmo com foco num botão)", page.inner_text("#btn-play") == "Continuar")
      check("…e não aciona o botão focado", page.inner_text("#sync-offset") == "0,0 s", page.inner_text("#sync-offset"))
      t1 = state(page)["lyricTime"]
      page.clock.run_for(3000)
      check("pausado: o tempo não anda", abs(state(page)["lyricTime"] - t1) < 0.01)
      page.keyboard.press("ArrowDown")
      check("↓ vai para a próxima linha", current_index(page) == 5)
      page.keyboard.press("ArrowUp")
      page.keyboard.press("ArrowUp")
      check("↑ volta linhas", current_index(page) == 3)
      page.keyboard.press("ArrowRight")
      check("→ = +0,5 s", page.inner_text("#sync-offset") == "+0,5 s")
      page.keyboard.press("ArrowLeft")

      page.clock.run_for(1000)  # termina a rolagem suave antes de tocar
      page.locator("#lyrics .line").nth(20).click()
      page.clock.run_for(100)
      check("tocar numa linha pula até ela (linha 21, 01:46)", current_index(page) == 20 and page.inner_text("#clock") == "01:46", page.inner_text("#clock"))
      page.keyboard.press("Space")
      page.clock.run_for(5_300)  # 01:41.7 + 5,3 = 01:47 → linha 21 (01:46.92)
      check("continua andando depois do pulo", current_index(page) == 21, str(current_index(page)))

      page.mouse.move(600, 400)
      page.mouse.wheel(0, 600)
      page.clock.run_for(100)
      check("rolar à mão mostra 'Voltar à linha atual'", page.is_visible("#btn-follow"))
      page.clock.run_for(4_500)
      check("depois de 4 s volta a seguir a letra sozinho", page.is_hidden("#btn-follow"))

      page.click("#btn-restart")
      check("Reiniciar: 00:00, sem linha atual, botão 'Iniciar'",
            page.inner_text("#clock") == "00:00" and current_index(page) == -1 and page.inner_text("#btn-play") == "Iniciar")

      print("\n3) Tamanho da fonte, espaçamento, ajustes")
      for _ in range(20):
          page.keyboard.press("+")
      check("'+' para no máximo de 96 px", page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--lyric-size').trim()") == "96px")
      for _ in range(30):
          page.keyboard.press("-")
      check("'−' para no mínimo de 28 px", page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--lyric-size').trim()") == "28px")
      page.click("#btn-font-up")
      check("botão A+ aumenta (28 → 32 px) e avisa", page.inner_text("#toast") == "Letra: 32 px")
      page.click("#btn-settings")
      check("Ajustes abre e foca o tamanho da letra", page.is_visible("#settings-panel") and page.evaluate("document.activeElement.id") == "font-size")
      page.keyboard.press("Space")
      check("Espaço num controle deslizante não dá play", page.inner_text("#btn-play") == "Iniciar")
      page.locator("#line-spacing").fill("2")
      check("espaçamento muda (2×)", page.inner_text("#line-spacing-value") == "2,0×" and page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--lyric-gap').trim()") == "2")
      page.locator("#font-size").fill("64")
      page.screenshot(path=str(SCREENS / "03-ajustes.png"))
      run_axe(page, "painel de ajustes")
      page.keyboard.press("Escape")
      check("Esc fecha os ajustes e devolve o foco", page.is_hidden("#settings-panel") and page.evaluate("document.activeElement.id") == "btn-settings")

      page.keyboard.press("f")
      page.wait_for_timeout(500)  # a tela cheia do navegador leva um instante (tempo real)
      fs = page.evaluate("!!document.fullscreenElement")
      toast_text = page.text_content("#toast")
      check("F pede tela cheia (ou avisa se o navegador recusar)",
            (fs and page.get_attribute("#btn-fullscreen", "aria-pressed") == "true") or "tela cheia" in toast_text,
            "ligou" if fs else f"navegador recusou: '{toast_text}'")
      if fs:
          page.keyboard.press("f")
          page.wait_for_timeout(500)
          check("F de novo sai da tela cheia", not page.evaluate("!!document.fullscreenElement"))

      check("tela sempre acesa (Wake Lock) ligada no modo palco", page.is_visible("#wake-pill"), page.text_content("#wake-status"))

      page.click("#btn-back")
      page.wait_for_selector("#search-view:not([hidden])")
      check("ao voltar para a busca, a tela pode apagar de novo (Wake Lock solto)", page.is_hidden("#wake-pill"))
      check("voltar para a busca devolve o foco ao campo", page.evaluate("document.activeElement.id") == "search-input")
      page.go_forward()
      page.go_back()
      check("gesto 'voltar' do navegador fica no site (na busca)", page.is_visible("#search-view") and page.url.startswith(BASE))
      check("sem erros no console", not page.errors, "; ".join(page.errors))
      page.context.close()

      print("\n4) Aquarela — pausas instrumentais")
      page = new_page(browser, clock=True)
      search(page, "aquarela toquinho", clock=True)
      page.click(".result >> nth=0")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("61 linhas, 4 pausas '♪' com texto para leitor de tela",
            page.locator("#lyrics .line").count() == 61 and page.locator("#lyrics .line.is-break .sr-only").count() == 4)
      page.click("#btn-play")
      page.clock.run_for(23_000)  # 23 s: pausa entre 00:21.81 e 00:27.76
      check("na pausa mostra 'Volta em 5 s'", page.inner_text("#next-in") == "Volta em 5 s", page.inner_text("#next-in"))
      check("sem erros no console", not page.errors, "; ".join(page.errors))
      page.context.close()

      print("\n5) Trem das Onze — versão SEM letra sincronizada (rolagem)")
      page = new_page(browser, clock=True)
      search(page, "trem das onze adoniran", clock=True)
      rows = page.eval_on_selector_all(".result", "els => els.map(e => e.querySelector('.badge').textContent.trim() + ' ' + e.dataset.id)")
      check("sincronizadas antes; a versão 10727799 aparece como 'só texto'", rows[-1] == "só texto 10727799" and rows[0].startswith("sincronizada"), str(rows))
      page.click(".result[data-id='10727799']")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("abre em rolagem livre (controles de velocidade)", page.is_visible("#transport-scroll") and page.is_hidden("#transport-synced"))
      check("opção 'no tempo da gravação' desativada", page.is_disabled("#mode-synced"))
      check("22 linhas e 6 quebras de estrofe preservadas",
            page.locator("#lyrics .line").count() == 22 and page.locator("#lyrics .line.stanza-start").count() == 6)
      check("crédito 'Letras: LRCLIB' na rolagem", page.inner_text("#transport-scroll [data-credit]") == "Letras: LRCLIB")
      page.screenshot(path=str(SCREENS / "04-rolagem-notebook.png"))
      top0 = page.evaluate("document.querySelector('#lyrics-viewport').scrollTop")
      page.click("#btn-scroll")
      check("botão vira 'Pausar'", page.inner_text("#btn-scroll") == "Pausar")
      page.clock.run_for(10_000)
      top1 = page.evaluate("document.querySelector('#lyrics-viewport').scrollTop")
      pxps = state(page)["speedPxPerSec"]
      check("rola sozinha (~16 linhas/min)", abs((top1 - top0) - pxps * 10) < pxps * 1.5, f"andou {top1 - top0:.0f}px, esperado {pxps * 10:.0f}px")
      check("linha atual acompanha a rolagem", current_index(page) >= 2, str(current_index(page)))
      page.click("#btn-faster")
      page.click("#btn-faster")
      check("velocidade ajustável (16 → 20 linhas/min)", page.inner_text("#speed-value") == "20 linhas/min")
      page.mouse.move(600, 400)
      page.mouse.wheel(0, 300)
      page.wait_for_timeout(400)  # rolagem do navegador (tempo real)
      page.clock.run_for(50)
      top2 = page.evaluate("document.querySelector('#lyrics-viewport').scrollTop")
      page.clock.run_for(1000)
      top2b = page.evaluate("document.querySelector('#lyrics-viewport').scrollTop")
      pxps = state(page)["speedPxPerSec"]
      check("rolagem à mão é respeitada e a automática continua dali",
            top2 > top1 + 150 and 0 <= top2b - top2 < pxps * 1.6, f"{top1:.0f} → mão {top2:.0f} → 1 s depois {top2b:.0f}")
      page.keyboard.press("Space")
      top3 = page.evaluate("document.querySelector('#lyrics-viewport').scrollTop")
      page.clock.run_for(3000)
      check("Espaço pausa a rolagem", abs(page.evaluate("document.querySelector('#lyrics-viewport').scrollTop") - top3) < 1)
      page.click("#btn-top")
      page.clock.run_for(800)
      check("'Começo' volta para a primeira linha", current_index(page) == 0)
      check("sem erros no console", not page.errors, "; ".join(page.errors))
      page.context.close()

      print("\n6) Não encontrei, colar letra, erros")
      page = new_page(browser)
      search(page, "xyzzy música inexistente")
      check("mensagem 'Não encontrei'", page.inner_text("#search-status").startswith("Não encontrei"))
      check("botão 'Colar a letra manualmente' em destaque", page.evaluate("document.querySelector('.manual-entry').classList.contains('is-prominent')"))
      page.click("#open-paste")
      check("janela de colar abre com o nome buscado", page.is_visible("#paste-dialog") and page.input_value("#paste-name") == "xyzzy música inexistente")
      page.click("#paste-dialog button[type=submit]")
      check("pede a letra se o campo estiver vazio", "Cole a letra" in page.inner_text("#paste-error"))
      run_axe(page, "janela de colar")
      page.fill("#paste-name", "")
      page.fill("#paste-text", "[ar:Banda da Casa]\n[ti:Música Nova]\n[00:02.00]Primeira linha\n[00:05.00][00:20.00]Refrão que repete\n[00:09.00]\n[00:12.00]Terceira")
      page.click("#paste-dialog button[type=submit]")
      page.wait_for_selector("#stage-view:not([hidden])")
      texts = page.eval_on_selector_all("#lyrics .line", "els => els.map(e => e.textContent)")
      check("LRC colado: metadados viram título, várias marcações viram 2 refrões",
            page.inner_text("#stage-title") == "Música Nova" and texts == ["Primeira linha", "Refrão que repete", "♪Pausa instrumental", "Terceira", "Refrão que repete"], str(texts))
      check("crédito muda para 'Letra colada por você'", page.inner_text("#transport-synced [data-credit]") == "Letra colada por você")
      page.click("#btn-back")
      page.click("#open-paste")
      page.fill("#paste-text", "Verso um\nVerso dois\n\n\nRefrão\n")
      page.click("#paste-dialog button[type=submit]")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("texto simples colado abre em rolagem com estrofes", page.is_visible("#transport-scroll") and page.locator("#lyrics .line.stanza-start").count() == 1)
      page.click("#btn-back")

      search(page, "dar erro")
      check("erro 500: mensagem e botão 'Tentar de novo'", page.is_visible("#search-retry") and "Algo deu errado" in page.inner_text("#search-status"))
      page.fake.busy_left = 1
      page.fill("#search-input", "ocupado")
      page.wait_for_selector("#search-status:has-text('Tentando de novo em 1 s')", timeout=3000)
      check("503 + Retry-After: avisa e espera 1 s", True)
      page.wait_for_selector(".result", timeout=4000)
      check("…e depois mostra os resultados", page.locator(".result").count() == 8)
      page.fake.offline = True
      search(page, "sem internet")
      check("sem internet: tenta o proxy e mostra 'Não consegui falar com o LRCLIB'", "Não consegui falar" in page.inner_text("#search-status"), page.inner_text("#search-status"))
      page.fake.offline = False
      page.goto(BASE + "?link=1#/musica/999")
      page.wait_for_selector("#search-status.is-error")
      check("link direto para id inexistente (404) mostra aviso", "não está mais disponível" in page.inner_text("#search-status"))
      page.goto(BASE + "?link=2#/musica/6886694")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("link direto #/musica/6886694 abre Aquarela", page.inner_text("#stage-title") == "Aquarela")
      page.go_back()
      page.evaluate("location.hash = '#/musica/14962324'")
      page.wait_for_selector("#stage-title:has-text('Evidências')")
      check("trocar o endereço com o site aberto também abre a música", page.is_visible("#stage-view"))
      page.go_back()
      check("…e 'voltar' leva para a busca", page.is_visible("#search-view"))
      # erros de rede de propósito (500, 503, 404, sem internet) aparecem no console do navegador; o resto não pode
      errs = [e for e in page.errors if "Failed to load resource" not in e and "ERR_INTERNET_DISCONNECTED" not in e]
      check("sem erros inesperados no console", not errs, "; ".join(errs))
      page.context.close()

      print("\n7) Menos movimento, tema claro, fonte para dislexia")
      page = new_page(browser, reduced=True)
      check("prefers-reduced-motion respeitado", page.get_attribute("html", "data-motion") == "reduce")
      search(page, "evidencias")
      page.click(".result >> nth=0")
      page.wait_for_selector("#stage-view:not([hidden])")
      page.locator("#lyrics .line").nth(10).click()
      tr = page.evaluate("getComputedStyle(document.querySelectorAll('#lyrics .line')[10]).transitionDuration")
      check("sem animação de transição", tr.startswith("0s"), tr)
      page.wait_for_timeout(50)
      vp = page.locator("#lyrics-viewport").bounding_box()
      cur = page.locator("#lyrics .line.is-current").bounding_box()
      check("rolagem instantânea (já posicionada em 50 ms)", abs((cur["y"] + cur["height"] / 2 - vp["y"]) / vp["height"] - 0.38) < 0.04)
      page.click("#btn-settings")
      page.check("#opt-light")
      page.check("#opt-dyslexic")
      page.wait_for_timeout(400)
      check("tema claro aplicado", page.get_attribute("html", "data-theme") == "light")
      fam = page.evaluate("getComputedStyle(document.querySelector('#lyrics .line')).fontFamily")
      check("fonte OpenDyslexic aplicada", fam.startswith('"OpenDyslexic"') or fam.startswith("OpenDyslexic"), fam)
      loaded = page.evaluate("document.fonts.check('700 32px OpenDyslexic')")
      check("fonte OpenDyslexic carregada", loaded)
      w = page.evaluate("[getComputedStyle(document.querySelector('#lyrics .line.is-current')).fontWeight, getComputedStyle(document.querySelector('#lyrics .line:not(.is-current)')).fontWeight]")
      check("com OpenDyslexic a linha atual continua mais grossa (700 x 400)", w == ["700", "400"], str(w))
      page.click("#settings-close")
      page.screenshot(path=str(SCREENS / "05-tema-claro-dislexia.png"))
      run_axe(page, "tema claro")
      page.reload()
      check("preferências lembradas após recarregar", page.get_attribute("html", "data-theme") == "light" and page.get_attribute("html", "data-font") == "dyslexic")
      page.context.close()

      page = new_page(browser, wake=False)
      page.click("#open-paste")
      page.fill("#paste-text", "linha um\nlinha dois")
      page.click("#paste-dialog button[type=submit]")
      page.wait_for_selector("#stage-view:not([hidden])")
      page.wait_for_timeout(300)
      check("se o aparelho negar a tela acesa, explica o que fazer", "bloqueio automático" in page.text_content("#wake-status"))
      page.context.close()

      print("\n8) Celular, tablet e notebook (retrato e paisagem)")
      sizes = {
          "celular-retrato": (390, 844),
          "celular-paisagem": (844, 390),
          "celular-pequeno": (360, 640),
          "tablet-retrato": (820, 1180),
          "tablet-paisagem": (1180, 820),
          "notebook": (1366, 768),
      }
      for name, (w, h) in sizes.items():
          page = new_page(browser, viewport=(w, h), has_touch=w < 1300, is_mobile=w < 600)
          search(page, "evidencias")
          if name == "celular-retrato":
              page.screenshot(path=str(SCREENS / f"06-{name}-busca.png"))
          page.click(".result >> nth=0")
          page.wait_for_selector("#stage-view:not([hidden])")
          page.locator("#lyrics .line").nth(6).click()
          page.wait_for_timeout(700)
          overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
          small = page.evaluate("""() => [...document.querySelectorAll('#stage-view button, #stage-view .segmented label')]
              .filter(b => b.offsetParent && !b.closest('[hidden]'))
              .map(b => { const r = b.getBoundingClientRect(); return [b.id || b.textContent.trim(), Math.round(r.width), Math.round(r.height)]; })
              .filter(([, w, h]) => w < 48 || h < 48)""")
          vis = page.evaluate("""() => { const vp = document.querySelector('#lyrics-viewport').getBoundingClientRect();
              const c = document.querySelector('#lyrics .line.is-current').getBoundingClientRect();
              return { lyricsH: Math.round(vp.height), inside: c.top >= vp.top && c.bottom <= vp.bottom }; }""")
          check(f"{name} {w}x{h}: sem rolagem lateral, alvos ≥ 48 px, linha atual visível",
                not overflow and not small and vis["inside"], f"altura da letra {vis['lyricsH']}px; pequenos={small}")
          banner = page.evaluate("""() => { const t = document.querySelector('#stage-title'), a = document.querySelector('#stage-artist-name');
              const r = t.getBoundingClientRect(), ra = a.getBoundingClientRect();
              return { title: t.innerText, artist: a.innerText, shown: r.width > 0 && r.top >= 0 && ra.width > 0 && r.bottom <= innerHeight }; }""")
          check(f"{name}: nome da música e quem canta sempre visíveis",
                banner["shown"] and banner["title"] == "Evidências" and banner["artist"] == "Chitãozinho E Xororó", str(banner))
          page.screenshot(path=str(SCREENS / f"07-{name}.png"))
          page.context.close()

      print("\n9) Teclado: foco visível")
      page = new_page(browser)
      page.keyboard.press("Tab")
      page.wait_for_timeout(300)  # a borda muda com uma transição curta
      focus = page.evaluate("(() => { const s = getComputedStyle(document.activeElement); return [document.activeElement.id, s.borderTopColor, s.boxShadow.includes('6px')]; })()")
      check("Tab foca o campo de busca com borda dourada e halo visível", focus == ["search-input", "rgb(245, 215, 127)", True], str(focus))
      search(page, "aquarela")
      page.keyboard.press("Tab")
      page.keyboard.press("Tab")
      page.screenshot(path=str(SCREENS / "08-foco-teclado.png"))
      page.context.close()

      print("\n10) Tablet + sem internet (repertório salvo no aparelho)")
      page = new_device_page(p, browser, "iPad Pro 11 landscape")
      ready = page.evaluate("navigator.serviceWorker.ready.then(() => true)")
      page.wait_for_selector("#offline-ready:not([hidden])")
      check("service worker instalado: 'Pronto para usar sem internet'", ready and page.is_visible("#offline-ready"))
      check("tela inicial mostra os repertórios (Geral vazio + 10 estilos)",
            page.locator("#rep-rail .sleeve").count() == 11 and "0 músicas" in page.inner_text("#rep-rail .sleeve[data-id='geral']"))

      search(page, "evidencias chitaozinho")
      page.tap(".result-save >> nth=0")
      page.wait_for_selector("#rep-dialog[open]")
      check("'Salvar' pergunta em quais estilos (o Geral é automático)", page.locator("#rep-dialog .pick-chip").count() == 10 and "Repertório Geral" in page.inner_text("#rep-dialog .chooser-geral"))
      run_axe(page, "janela salvar em repertórios")
      save_dialog(page, ["modao", "romanticas"])
      page.wait_for_selector(".result-save[data-saved='true']")
      check("salvou no Geral e nos estilos escolhidos", "salva em Modão, Românticas e no Geral" in page.text_content("#toast"), page.text_content("#toast"))
      check("salvar usou /api/get/{id}", page.fake.gets[-1:] == ["14962324"], str(page.fake.gets))
      search(page, "aquarela toquinho")
      page.tap(".result-save >> nth=0")
      save_dialog(page)
      page.wait_for_selector(".result-save[data-saved='true']")
      check("sem escolher estilo: vai só para o Geral", "salva no Repertório Geral" in page.text_content("#toast"), page.text_content("#toast"))
      search(page, "trem das onze adoniran")
      page.tap(".result-save[data-id='10727799']")
      save_dialog(page, ["modao"])
      page.wait_for_selector(".result-save[data-id='10727799'][data-saved='true']")
      page.fill("#search-input", "")
      page.tap("#open-paste")
      page.fill("#paste-name", "Abertura da banda")
      page.fill("#paste-text", "Boa noite, gente\nVamos cantar\n\nRefrão da casa")
      page.tap("#paste-dialog button[type=submit]")
      page.wait_for_selector("#stage-view:not([hidden])")
      page.tap("#btn-save")
      save_dialog(page)
      check("letra colada também pode ser salva (botão vira 'Salva')", page.inner_text("#btn-save .save-label") == "Salva")
      page.tap("#btn-back")
      page.wait_for_selector("#search-view:not([hidden])")
      check("cartão do Geral na tela inicial conta 4 músicas", "4 músicas" in page.inner_text("#rep-rail .sleeve[data-id='geral']"))
      page.tap("#rep-rail .sleeve[data-id='geral'] .sleeve-link")
      page.wait_for_selector("#rep-view:not([hidden]) .rep-songs")
      check("Repertório Geral com 4 músicas, na ordem em que foram salvas",
            setlist_titles(page) == ["Evidências", "Aquarela", "Adoniran Barbosa O trem das onze", "Abertura da banda"]
            and page.inner_text(".rep-stat-count") == "4 músicas", str(setlist_titles(page)))
      check("lista limpa: subir/descer/apagar escondidos fora do 'Organizar'", page.locator(".song [data-role='up']").count() == 0)
      page.tap(".rep-organize")
      check("'Organizar' mostra subir, descer e apagar", page.is_visible(".song:nth-child(4) [data-role='up']")
            and page.get_attribute(".rep-organize", "aria-pressed") == "true")
      page.tap(".song:nth-child(4) [data-role='up']")
      page.tap(".song:nth-child(3) [data-role='up']")
      page.tap(".song:nth-child(2) [data-role='up']")
      page.tap(".rep-organize")
      check("ordem do show ajustável (abertura subiu para 1º)", setlist_titles(page)[0] == "Abertura da banda", str(setlist_titles(page)))
      page.screenshot(path=str(SCREENS / "09-tablet-repertorio.png"))
      run_axe(page, "repertório geral")

      # ---------- sem internet ----------
      requests_before = len(page.fake.searches) + len(page.fake.gets)
      page.context.set_offline(True)
      page.reload()
      page.wait_for_selector("#rep-view:not([hidden]) .rep-songs .song")
      check("SEM INTERNET: o site abre mesmo assim (na página do Geral)", page.title() == "Repertório Geral · Letra Palco", page.title())
      check("repertório continua lá (4 músicas)", len(setlist_titles(page)) == 4)
      page.tap(".rep-back")
      page.wait_for_selector("#rep-view:not([hidden]) .sleeves")
      check("'Repertórios' volta para a biblioteca", page.inner_text("#rep-title") == "Repertórios")
      page.tap(".rep-back")
      page.wait_for_selector("#search-view:not([hidden])")
      check("aviso de sem internet aparece", page.is_visible("#net-banner"))
      brand_ok = page.evaluate("""() => Promise.all([...document.querySelectorAll('.artist img')].map(i => i.decode().then(() => i.naturalWidth > 0).catch(() => false)))""")
      check("logo e foto da Amanda aparecem sem internet", len(brand_ok) == 2 and all(brand_ok), str(brand_ok))
      check("fonte de leitura carregada sem internet", page.evaluate("document.fonts.load('700 40px \"Atkinson Hyperlegible Next\"').then(f => f.length > 0)"))
      search(page, "outra musica")
      check("busca sem internet avisa e aponta para o repertório", "Sem internet agora" in page.inner_text("#search-status"), page.inner_text("#search-status"))

      open_rep(page)
      page.tap(".song:nth-child(2) [data-role='open']")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("abre 'Evidências' do aparelho: 53 linhas, crédito LRCLIB",
            page.inner_text("#stage-title") == "Evidências" and page.locator("#lyrics .line").count() == 53
            and page.inner_text("#transport-synced [data-credit]") == "Letras: LRCLIB")
      page.tap("#btn-play")
      page.wait_for_timeout(300)
      page.locator("#lyrics .line").nth(8).tap()
      page.wait_for_timeout(700)
      check("tocar numa linha com o dedo pula até ela", current_index(page) == 8, str(current_index(page)))
      page.keyboard.press("PageDown")
      check("pedal Bluetooth (PageDown) avança uma linha", current_index(page) == 9, str(current_index(page)))
      page.keyboard.press("PageUp")
      check("pedal Bluetooth (PageUp) volta uma linha", current_index(page) == 8)
      sel = page.evaluate("[getComputedStyle(document.querySelector('#lyrics')).userSelect, getComputedStyle(document.querySelector('#lyrics-viewport')).touchAction]")
      check("letra sem seleção de texto e sem zoom por toque duplo", sel == ["none", "manipulation"], str(sel))
      page.tap("#btn-sync-plus")
      page.screenshot(path=str(SCREENS / "10-tablet-palco-sem-internet.png"))
      check("'Próxima' aparece com o nome da próxima música",
            page.is_visible("#btn-next-song") and "Aquarela" in page.text_content("#btn-next-song"))
      page.tap("#btn-next-song")
      page.wait_for_selector("#stage-title:has-text('Aquarela')")
      check("'Próxima' abre a música seguinte sem internet", page.locator("#lyrics .line").count() == 61)
      page.keyboard.press("n")
      page.wait_for_selector("#stage-title:has-text('trem das onze')")
      check("tecla N também vai para a próxima (Trem das Onze, rolagem)", page.is_visible("#transport-scroll"))
      check("na última música, 'Próxima' fica desativada (4/4)", page.is_disabled("#btn-next-song") and "4/4" in page.inner_text("#song-pos"))
      check("…e 'Anterior' continua ativa", page.is_enabled("#btn-prev-song"))
      page.keyboard.press("n")
      check("N na última avisa que acabou o repertório", "última música" in page.text_content("#toast"))
      page.keyboard.press("a")
      page.wait_for_selector("#stage-title:has-text('Aquarela')")
      check("tecla A volta para a música anterior (Aquarela, 3/4)", "3/4" in page.inner_text("#song-pos"))
      page.tap("#btn-prev-song")
      page.wait_for_selector("#stage-title:has-text('Evidências')")
      check("botão 'Anterior' volta mais uma (Evidências, 2/4), com a sincronia dela",
            page.inner_text("#sync-offset") == "+0,5 s" and page.inner_text("#btn-play") == "Iniciar")
      page.tap("#btn-prev-song")
      page.wait_for_selector("#stage-title:has-text('Abertura da banda')")
      check("na primeira música, 'Anterior' fica desativada (1/4)", page.is_disabled("#btn-prev-song") and "1/4" in page.inner_text("#song-pos"))
      page.go_back()
      page.wait_for_selector("#rep-view:not([hidden]) .rep-songs")
      check("'voltar' depois de várias músicas leva de volta ao repertório", page.is_visible(".rep-songs"))
      subs = page.eval_on_selector_all(".song-meta", "els => els.map(e => e.textContent)")
      check("o ajuste de sincronia ficou guardado na música", "sincronia +0,5 s" in subs[1], subs[1])
      page.tap(".song:nth-child(2) [data-role='open']")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("ao reabrir, a sincronia volta em +0,5 s", page.inner_text("#sync-offset") == "+0,5 s")
      page.tap("#btn-back")
      page.goto(BASE + "?offline=1#/musica/6886694")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("link direto sem internet abre a cópia salva (Aquarela)", page.inner_text("#stage-title") == "Aquarela")
      page.go_back()
      page.wait_for_selector("#search-view:not([hidden])")
      open_rep(page)
      page.tap(".rep-organize")
      page.tap(".song:nth-child(4) [data-role='remove']")
      page.wait_for_selector("#confirm-dialog[open]")
      check("'Apagar' pede confirmação e avisa dos estilos", "sai de 1 repertório" in page.inner_text("#confirm-message"), page.inner_text("#confirm-message"))
      page.tap("#confirm-ok")
      page.wait_for_timeout(400)
      check("confirmou: apagou (fica com 3)", len(setlist_titles(page)) == 3)
      check("sem internet, nada foi pedido ao LRCLIB", len(page.fake.searches) + len(page.fake.gets) == requests_before)
      page.context.set_offline(False)
      page.wait_for_timeout(200)
      check("internet voltou: o aviso some", page.is_hidden("#net-banner"))
      errs = [e for e in page.errors if "Failed to load resource" not in e and "ERR_INTERNET_DISCONNECTED" not in e]
      check("sem erros no console", not errs, "; ".join(errs))
      page.context.close()

      for device in ["iPad Pro 11", "iPad Mini", "Galaxy Tab S4", "Galaxy Tab S4 landscape"]:
          page = new_device_page(p, browser, device, sw=False)
          search(page, "evidencias")
          page.tap(".result-save >> nth=0")
          save_dialog(page)
          page.wait_for_selector(".result-save[data-saved='true']")
          page.tap(".result >> nth=0")
          page.wait_for_selector("#stage-view:not([hidden])")
          page.locator("#lyrics .line").nth(6).tap()
          page.wait_for_timeout(700)
          w, h = page.viewport_size["width"], page.viewport_size["height"]
          overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
          small = page.evaluate("""() => [...document.querySelectorAll('#stage-view button')]
              .filter(b => b.offsetParent && !b.closest('[hidden]'))
              .map(b => { const r = b.getBoundingClientRect(); return [b.id || b.textContent.trim(), Math.round(r.width), Math.round(r.height)]; })
              .filter(([, w, h]) => w < 48 || h < 48)""")
          top_fits = page.evaluate("(() => { const t = document.querySelector('.stage-top'); return t.scrollWidth <= t.clientWidth + 1; })()")
          inside = page.evaluate("""(() => { const vp = document.querySelector('#lyrics-viewport').getBoundingClientRect();
              const c = document.querySelector('#lyrics .line.is-current').getBoundingClientRect();
              return c.top >= vp.top && c.bottom <= vp.bottom; })()""")
          check(f"{device} {w}x{h}: barra cabe, botões ≥ 48 px, linha atual visível",
                not overflow and not small and top_fits and inside, f"pequenos={small} barra_cabe={top_fits}")
          check(f"{device}: faixa com a música e o artista visível", page.is_visible("#stage-title") and page.is_visible("#stage-artist-name")
                and page.inner_text("#stage-artist-name") == "Chitãozinho E Xororó")
          page.screenshot(path=str(SCREENS / f"11-{device.replace(' ', '-').lower()}.png"))
          page.context.close()

      print("\n11) Instalar como app (clicar no ícone e já abrir)")
      page = new_device_page(p, browser, "Galaxy Tab S4 landscape")
      check("Android: sem convite do navegador, o cartão fica escondido", page.is_hidden("#install-card"))
      page.evaluate("""() => {
          const e = new Event('beforeinstallprompt');
          e.prompt = () => { window.__prompted = true; return Promise.resolve(); };
          e.userChoice = Promise.resolve({ outcome: 'accepted' });
          window.dispatchEvent(e);
      }""")
      check("Android: navegador pode instalar → aparece 'Instalar app'", page.is_visible("#install-card") and page.is_visible("#btn-install"))
      page.screenshot(path=str(SCREENS / "12-instalar-android.png"))
      run_axe(page, "cartão instalar (Android)")
      page.tap("#btn-install")
      page.wait_for_timeout(200)
      check("um toque em 'Instalar app' abre a instalação do navegador", page.evaluate("window.__prompted === true"))
      check("depois de aceitar, o cartão some", page.is_hidden("#install-card"))
      page.evaluate("window.dispatchEvent(new Event('appinstalled'))")
      check("avisa que agora é só tocar no ícone", "tocar no ícone" in page.text_content("#toast"))
      page.context.close()

      page = new_device_page(p, browser, "iPad Pro 11", sw=False)
      check("iPad no Safari: mostra os 2 passos (Compartilhar → Tela de Início)",
            page.is_visible("#install-card") and page.is_visible("#install-apple-steps") and page.is_hidden("#btn-install"))
      page.screenshot(path=str(SCREENS / "13-instalar-ipad.png"))
      run_axe(page, "cartão instalar (iPad)")
      page.tap("#install-dismiss")
      check("'Agora não' esconde o cartão", page.is_hidden("#install-card"))
      page.reload()
      check("…e ele não volta ao recarregar", page.is_hidden("#install-card"))
      page.context.close()

      d = {k: v for k, v in p.devices["iPad Pro 11"].items() if k != "default_browser_type"}
      context = browser.new_context(**d, service_workers="block")
      context.add_init_script("Object.defineProperty(navigator, 'standalone', { get: () => true })")
      page = context.new_page()
      page.goto(BASE)
      page.wait_for_selector("#search-input")
      check("aberto pelo ícone (app instalado): nada de cartão, vai direto ao uso", page.is_hidden("#install-card"))
      context.close()

      print("\n12) Palavra por palavra e passos de sincronia")
      page = new_page(browser, clock=True)
      search(page, "evidencias", clock=True)
      page.click(".result >> nth=0")
      page.wait_for_selector("#stage-view:not([hidden])")
      page.click("#btn-settings")
      page.check("#anim-word")
      page.click("#settings-close")
      check("opção 'Palavra por palavra' nos Ajustes", page.evaluate("document.querySelector('#lyrics').classList.contains('word-mode')"))
      page.click("#btn-play")
      def sung():
          return page.evaluate("document.querySelectorAll('#lyrics .line.is-current .w.is-sung').length")
      def total_words():
          return page.evaluate("document.querySelectorAll('#lyrics .line.is-current .w').length")
      page.clock.run_for(12_400)
      check("no início da linha, só a 1ª palavra acesa", current_index(page) == 0 and sung() == 1, f"{sung()} de {total_words()}")
      page.clock.run_for(2_000)
      mid = sung()
      check("as palavras vão acendendo no ritmo (meio da linha)", 1 < mid < total_words(), f"{mid} de {total_words()}")
      page.clock.run_for(2_400)
      check("no fim da linha, todas acesas", sung() == total_words(), f"{sung()} de {total_words()}")
      colors = page.evaluate("""() => { const ws = [...document.querySelectorAll('#lyrics .line.is-current .w')];
          return [getComputedStyle(ws[0]).color]; }""")
      check("palavra cantada em dourado", colors[0] == "rgb(232, 190, 79)", str(colors))
      page.clock.run_for(600)  # 17,4 s: linha 2
      check("linha nova recomeça do início (1ª ou 2ª palavra acesa)", current_index(page) == 1 and 1 <= sung() <= 2 < total_words(), f"{sung()}")
      unsung = page.evaluate("getComputedStyle(document.querySelectorAll('#lyrics .line.is-current .w')[3]).color")
      check("palavras que ainda vêm ficam legíveis (cinza claro, AAA)", unsung == "rgb(199, 199, 199)", unsung)
      page.screenshot(path=str(SCREENS / "14-palavra-por-palavra.png"))
      t_before = state(page)["lyricTime"]
      page.keyboard.press("l")
      t_after = state(page)["lyricTime"]
      wm = page.evaluate("document.querySelector('#lyrics').classList.contains('word-mode')")
      check("tecla L volta para linha por linha sem mexer no tempo",
            not wm and sung() == 0 and abs(t_after - t_before) < 0.1, f"word-mode={wm} acesas={sung()} Δt={t_after - t_before:.3f} foco={page.evaluate('document.activeElement.id')}")
      page.keyboard.press("l")
      check("…e L de novo volta para palavra por palavra na mesma hora", sung() >= 1)

      page.select_option("#sync-step", "0.1")
      check("passo 0,1 s: botões mostram −0,1 s / +0,1 s",
            page.inner_text("#btn-sync-minus .sync-amount") == "−0,1 s" and page.inner_text("#btn-sync-plus .sync-amount") == "+0,1 s")
      page.click("#btn-sync-plus")
      check("+0,1 s", page.inner_text("#sync-offset") == "+0,1 s", page.inner_text("#sync-offset"))
      page.select_option("#sync-step", "0.25")
      page.click("#btn-sync-plus")
      check("+0,25 s soma certinho (+0,35 s)", page.inner_text("#sync-offset") == "+0,35 s", page.inner_text("#sync-offset"))
      for step, label in [("1", "+1 s"), ("2", "+2 s"), ("5", "+5 s")]:
          page.select_option("#sync-step", step)
          check(f"passo {label.strip('+')} disponível", page.inner_text("#btn-sync-plus .sync-amount") == label)
      t0 = state(page)["lyricTime"]
      page.keyboard.press("ArrowRight")
      t1 = state(page)["lyricTime"]
      check("→ usa o passo escolhido (5 s adianta a letra 5 s)", abs((t1 - t0) - 5) < 0.05 and page.inner_text("#sync-offset") == "+5,35 s",
            f"{t1 - t0:.2f}s, {page.inner_text('#sync-offset')}")
      page.click("#btn-sync-minus")
      page.click("#btn-sync-minus")
      check("−5 s duas vezes: −4,65 s", page.inner_text("#sync-offset") == "−4,65 s", page.inner_text("#sync-offset"))
      run_axe(page, "palco com passo e palavra por palavra")
      page.goto(BASE)
      page.wait_for_selector("#search-input")
      check("passo e animação ficam lembrados", page.evaluate("JSON.parse(localStorage.getItem('letra-palco:ajustes:v1')).syncStep") == 5
            and page.evaluate("JSON.parse(localStorage.getItem('letra-palco:ajustes:v1')).animation") == "word")
      search(page, "trem das onze", clock=True)
      page.click(".result[data-id='10727799']")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("na rolagem livre (sem tempos) a opção de animação fica desativada", page.is_disabled("#anim-word"))
      check("sem erros no console", not page.errors, "; ".join(page.errors))
      page.context.close()

      print("\n13) Tela inicial")
      for name, (w, h) in {"inicio-notebook": (1366, 900), "inicio-tablet": (820, 1180), "inicio-celular": (390, 844)}.items():
          page = new_page(browser, viewport=(w, h))
          overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
          h1 = page.inner_text("#app-title")
          label = page.inner_text("label[for='search-input']")
          check(f"{name}: marca, pergunta da busca e nada vazando", h1.lower() == "letra palco" and label == "Qual música vem agora?" and not overflow)
          page.screenshot(path=str(SCREENS / f"15-{name}.png"), full_page=True)
          page.context.close()
      page = new_page(browser)
      page.evaluate("""() => localStorage.setItem('letra-palco:repertorio:v1', JSON.stringify({version: 1, songs: [
          {key: 'colada:a', source: 'colada', title: 'Primeira', artist: '', plainLyrics: 'oi\\ntchau'},
          {key: 'colada:b', source: 'colada', title: 'Segunda', artist: '', plainLyrics: 'olá'}]}))""")
      page.reload()
      open_rep(page)
      page.click(".rep-start")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("'Começar o show' abre a 1ª música do repertório", page.inner_text("#stage-title") == "Primeira" and "1/2" in page.inner_text("#song-pos"))
      page.click("#btn-next-song")
      page.wait_for_selector("#stage-title:has-text('Segunda')")
      check("'Próxima' vai para a 2ª", "2/2" in page.inner_text("#song-pos"))
      check("o botão de voltar diz 'Voltar' (para o repertório)", page.inner_text("#btn-back .ctrl-label") == "Voltar")
      page.click("#btn-back")
      page.wait_for_selector("#rep-view:not([hidden])")
      check("botão Voltar volta para a página do repertório", page.is_visible(".rep-songs"))
      page.click(".rep-back")
      page.wait_for_selector("#rep-view:not([hidden]) .sleeves")
      page.click(".rep-back")
      page.wait_for_selector("#search-view:not([hidden])")
      check("'Repertórios' leva à biblioteca e 'Início' volta para a tela inicial", page.is_visible("#search-view"))
      check("ao voltar, o foco fica no cartão da tela inicial", page.evaluate("document.activeElement.closest('#rep-home') !== null"))
      run_axe(page, "tela inicial com repertório")
      page.context.close()


      print("\n14) Identidade da Amanda Lopes")
      page = new_page(browser, splash=True)
      check("abertura com o logo da Amanda aparece ao abrir", page.is_visible("#splash .splash-logo"))
      page.screenshot(path=str(SCREENS / "16-abertura.png"))
      page.wait_for_selector("#splash", state="detached", timeout=4000)
      check("…e some sozinha em menos de 2 s", True)
      page.reload()
      check("na mesma sessão, a abertura não repete", page.evaluate("!document.querySelector('#splash') || getComputedStyle(document.querySelector('#splash')).display === 'none'"))
      imgs = page.evaluate("""() => [...document.querySelectorAll('.artist img, .appbar img')].map(i => [i.getAttribute('src'), i.complete && i.naturalWidth > 0])""")
      check("logo, monograma e foto da Amanda carregados", len(imgs) == 3 and all(ok for _, ok in imgs), str(imgs))
      check("foto com texto alternativo", page.get_attribute(".artist-photo", "alt") == "Amanda Lopes cantando ao microfone")
      check("logo com texto alternativo", page.get_attribute(".artist-logo", "alt") == "Amanda Lopes")
      greeting = page.inner_text("#greeting")
      check("saudação sertaneja para a Amanda", "Amanda" in greeting and "{" not in greeting, greeting)
      greetings = {greeting}
      for _ in range(5):
          page.reload()
          greetings.add(page.inner_text("#greeting"))
      check("a cada vez que abre, uma saudação diferente (6 aberturas, 6 frases)", len(greetings) == 6, " | ".join(greetings))
      check("Instagram @amandalopescantora_ no rodapé", page.get_attribute(".instagram", "href") == "https://www.instagram.com/amandalopescantora_/" and page.inner_text(".instagram") == "@amandalopescantora_")
      check("ícone do app é o monograma dela", page.evaluate("fetch('icons/icon-192.png').then(r => r.ok)"))
      font = page.evaluate("document.fonts.load('italic 600 32px \"Cormorant Garamond\"').then(f => f.length > 0)")
      check("fonte serifada da saudação carregada", font)
      run_axe(page, "tela inicial da Amanda")
      page.context.close()
      page = new_page(browser, splash=True, reduced=True)
      check("com 'menos movimento', a abertura nem aparece", page.evaluate("!document.querySelector('#splash') || getComputedStyle(document.querySelector('#splash')).display === 'none'"))
      page.context.close()

      print("\n15) Modo tela cheia (foco na letra)")
      def seed_setlist(page):
          songs = []
          for tid in ["14962324", "6886694", "10727799"]:
              t = FX["byId"][tid]
              songs.append({"key": f"lrclib:{tid}", "source": "lrclib", "lrclibId": int(tid), "title": t["trackName"], "artist": t["artistName"],
                            "duration": t["duration"], "syncedLyrics": t.get("syncedLyrics"), "plainLyrics": t.get("plainLyrics"), "offset": 0, "mode": None})
          page.evaluate("s => localStorage.setItem('letra-palco:repertorio:v1', JSON.stringify({version: 1, songs: s}))", songs)
          page.reload()
          open_rep(page)

      def focus_on(page):
          return page.get_attribute("#stage-view", "data-focus") == "on"

      page = new_page(browser, clock=True)
      seed_setlist(page)
      page.click(".rep-start")
      page.wait_for_selector("#stage-view:not([hidden])")
      check("botão do modo tela cheia com ícone e nome", page.is_visible("#btn-fullscreen") and page.get_attribute("#btn-fullscreen", "aria-label") == "Modo tela cheia")
      page.click("#btn-play")
      page.clock.run_for(31_000)  # 31 s → linha 5
      before = state(page)
      idx_before = current_index(page)
      page.click("#btn-fullscreen")
      page.clock.run_for(100)
      check("ligou o modo tela cheia", focus_on(page) and page.get_attribute("#btn-fullscreen", "aria-pressed") == "true")
      fs = page.evaluate("!!document.fullscreenElement")
      check("usa a API Fullscreen do navegador", fs)
      hidden = page.evaluate("""() => ['.stage-top', '#transport-synced', '#settings-panel'].every(s => {
          const el = document.querySelector(s); return !el || getComputedStyle(el).display === 'none' || el.hidden; })""")
      check("esconde barra de cima, controles de baixo e ajustes", hidden)
      check("nome da música continua visível", page.is_visible("#stage-title") and page.inner_text("#stage-title") == "Evidências")
      vp = page.locator("#lyrics-viewport").bounding_box()
      win_h = page.evaluate("innerHeight")
      check("letra ocupa quase toda a tela (≥ 85% da altura)", vp["height"] / win_h >= 0.85, f"{vp['height'] / win_h:.2f}")
      check("letra centralizada", page.evaluate("getComputedStyle(document.querySelector('#lyrics .line')).textAlign") == "center")
      after = state(page)
      check("a música continua tocando, no mesmo ponto", after["running"] and abs(after["lyricTime"] - before["lyricTime"]) < 0.3 and current_index(page) == idx_before,
            f"{before['lyricTime']:.2f} → {after['lyricTime']:.2f}, linha {idx_before} → {current_index(page)}")
      page.clock.run_for(1_000)
      check("…e a sincronia segue andando (+1 s)", abs(state(page)["lyricTime"] - after["lyricTime"] - 1.0) < 0.05)
      cur = page.locator("#lyrics .line.is-current").bounding_box()
      vp = page.locator("#lyrics-viewport").bounding_box()
      pos = (cur["y"] + cur["height"] / 2 - vp["y"]) / vp["height"]
      check("linha atual continua na altura de leitura (~38%)", abs(pos - 0.38) < 0.05, f"{pos:.3f}")
      check("controles discretos: anterior, sincronia, play, próxima, letra e sair",
            all(page.is_visible(s) for s in ["#fc-prev", "#fc-minus", "#fc-play", "#fc-plus", "#fc-next", "#fc-font-down", "#fc-font-up", "#fc-exit"]))
      check("o play discreto mostra 'Pausar' com a música andando", page.get_attribute("#fc-play", "aria-label") == "Pausar")
      page.screenshot(path=str(SCREENS / "17-tela-cheia-controles.png"))
      run_axe(page, "modo tela cheia")
      page.clock.run_for(3_200)
      check("controles somem sozinhos durante a música", page.get_attribute("#stage-view", "data-fc") == "hidden")
      page.wait_for_timeout(600)  # transição de opacidade (tempo real)
      check("…de verdade (invisíveis e sem receber toque)", page.evaluate("getComputedStyle(document.querySelector('#focus-controls')).opacity") == "0"
            and page.evaluate("getComputedStyle(document.querySelector('#focus-controls')).pointerEvents") == "none")
      page.screenshot(path=str(SCREENS / "18-tela-cheia-so-letra.png"))
      page.mouse.move(400, 300)
      page.mouse.move(420, 320)
      check("mexer o mouse traz os controles de volta", page.get_attribute("#stage-view", "data-fc") == "visible")
      size0 = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--lyric-size').trim()")
      page.click("#fc-font-up")
      size1 = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--lyric-size').trim()")
      check("A+ aumenta a letra na tela cheia", int(size1[:-2]) == int(size0[:-2]) + 4, f"{size0} → {size1}")
      page.click("#fc-font-down")
      page.keyboard.press("+")
      check("tecla + também aumenta", page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--lyric-size').trim()") == size1)
      page.keyboard.press("-")
      page.click("#fc-plus")
      check("+0,5 s pelo controle discreto ajusta a sincronia", abs(state(page)["offset"] - 0.5) < 0.001 and page.inner_text("#sync-offset") == "+0,5 s")
      page.click("#fc-minus")
      check("−0,5 s volta a sincronia", abs(state(page)["offset"]) < 0.001)
      page.click("#fc-play")
      check("pausa pelo play discreto", not state(page)["running"] and page.get_attribute("#fc-play", "aria-label") == "Continuar")
      page.clock.run_for(4_000)
      check("pausado: os controles ficam à mostra", page.get_attribute("#stage-view", "data-fc") == "visible")
      check("anterior desativado na 1ª música", page.is_disabled("#fc-prev"))
      page.click("#fc-next")
      page.wait_for_selector("#stage-title:has-text('Aquarela')")
      check("próxima música sem sair da tela cheia", focus_on(page) and "2/3" in page.inner_text("#song-pos") and page.evaluate("!!document.fullscreenElement") == fs)
      check("na próxima música o foco vai para o play discreto", page.evaluate("document.activeElement.id") == "fc-play")
      page.click("#fc-play")
      page.clock.run_for(20_000)
      before = state(page)
      idx_before = current_index(page)
      size_before = page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--lyric-size').trim()")
      page.keyboard.press("Escape")
      page.clock.run_for(50)
      page.wait_for_timeout(300)
      check("Esc sai da tela cheia", not focus_on(page) and not page.evaluate("!!document.fullscreenElement"))
      restored = page.evaluate("""() => ['.stage-top', '#transport-synced'].every(s => getComputedStyle(document.querySelector(s)).display !== 'none')""")
      check("interface volta como era (barra de cima e controles)", restored and page.is_visible("#btn-play") and page.is_hidden("#focus-controls") and page.is_hidden("#fc-exit"))
      check("mesma música, tocando, no mesmo ponto (não reiniciou)", page.inner_text("#stage-title") == "Aquarela" and state(page)["running"]
            and 0 <= state(page)["lyricTime"] - before["lyricTime"] < 1 and current_index(page) == idx_before and page.inner_text("#btn-play") == "Pausar",
            f"{before['lyricTime']:.2f} → {state(page)['lyricTime']:.2f}")
      check("tamanho da letra escolhido continua", page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--lyric-size').trim()") == size_before)
      check("alinhamento volta ao escolhido (à esquerda)", page.evaluate("getComputedStyle(document.querySelector('#lyrics .line')).textAlign") in ("start", "left"))
      check("botão do modo volta a 'desligado' e recebe o foco", page.get_attribute("#btn-fullscreen", "aria-pressed") == "false" and page.evaluate("document.activeElement.id") == "btn-fullscreen")
      page.keyboard.press("f")
      page.clock.run_for(50)
      check("tecla F liga o modo tela cheia", focus_on(page))
      page.click("#fc-exit")
      page.clock.run_for(50)
      page.wait_for_timeout(300)
      check("botão discreto 'Sair da tela cheia' sai", not focus_on(page) and not page.evaluate("!!document.fullscreenElement") and state(page)["running"])
      if fs:
          page.click("#btn-fullscreen")
          page.wait_for_timeout(300)
          page.evaluate("document.exitFullscreen()")  # o mesmo que o Esc do próprio navegador faz
          page.wait_for_timeout(300)
          check("quando o navegador sai da tela cheia (Esc dele), a interface volta junto", not focus_on(page) and page.is_visible(".stage-top"))
      page.click("#btn-fullscreen")
      page.clock.run_for(50)
      page.go_back()
      page.wait_for_selector("#rep-view:not([hidden])")
      page.wait_for_timeout(300)
      check("voltar (gesto do celular) também sai da tela cheia", page.get_attribute("#stage-view", "data-focus") != "on" and not page.evaluate("!!document.fullscreenElement")
            and page.evaluate("document.documentElement.dataset.focus") is None)
      check("sem erros no console", not page.errors, "; ".join(page.errors))
      page.context.close()

      # Celular sem a API Fullscreen (como o Safari do iPhone): o modo funciona dentro da janela.
      for label, (w, h) in {"celular em pé": (390, 844), "celular deitado": (844, 390)}.items():
          context = browser.new_context(viewport={"width": w, "height": h}, is_mobile=True, has_touch=True, device_scale_factor=2, service_workers="block")
          context.grant_permissions(["screen-wake-lock"], origin=BASE.rstrip("/"))
          context.add_init_script("""
              try { sessionStorage.setItem('letra-palco:abertura', '1') } catch (e) {}
              Object.defineProperty(Element.prototype, 'requestFullscreen', { value: undefined, configurable: true });
              Object.defineProperty(Element.prototype, 'webkitRequestFullscreen', { value: undefined, configurable: true });
              Object.defineProperty(Document.prototype, 'fullscreenEnabled', { get: () => false, configurable: true });
          """)
          page = context.new_page()
          page.errors = []
          page.on("pageerror", lambda e: page.errors.append(f"pageerror: {e}"))
          page.on("console", lambda m: page.errors.append(f"{m.type}: {m.text}") if m.type == "error" else None)
          page.fake = FakeLrclib()
          context.route("https://lrclib.net/**", page.fake)
          page.goto(BASE)
          seed_setlist(page)
          page.tap(".rep-start")
          page.wait_for_selector("#stage-view:not([hidden])")
          mini = "#btn-focus-mini" if w <= 600 else "#btn-fullscreen"
          check(f"{label}: botão do modo tela cheia à vista", page.is_visible(mini))
          page.tap("#btn-play")
          page.wait_for_timeout(1500)
          t0 = state(page)["lyricTime"]
          page.tap(mini)
          page.wait_for_timeout(200)
          check(f"{label}: liga mesmo sem a API Fullscreen", focus_on(page) and page.is_hidden(".stage-top") and state(page)["running"] and state(page)["lyricTime"] >= t0)
          check(f"{label}: avisa como usar a tela toda (instalar o app)", "Adicionar à Tela de Início" in (page.text_content("#toast") or ""))
          overflow = page.evaluate("document.documentElement.scrollWidth > innerWidth")
          bar = page.locator("#focus-controls").bounding_box()
          check(f"{label}: controles cabem na tela", not overflow and bar["x"] >= 0 and bar["x"] + bar["width"] <= w and bar["y"] + bar["height"] <= h,
                f"{bar}")
          sizes = page.evaluate("[...document.querySelectorAll('#focus-controls .fc-btn, #fc-exit')].filter(b => b.offsetParent).map(b => [b.offsetWidth, b.offsetHeight])")
          check(f"{label}: botões com pelo menos 48 px", all(a >= 48 and b >= 48 for a, b in sizes), str(sizes))
          vp = page.locator("#lyrics-viewport").bounding_box()
          check(f"{label}: letra com quase a tela toda", vp["height"] / h >= 0.8, f"{vp['height'] / h:.2f}")
          title = page.locator("#stage-title").bounding_box()
          exit_box = page.locator("#fc-exit").bounding_box()
          check(f"{label}: nome da música à vista e sem ficar embaixo do botão Sair",
                page.is_visible("#stage-title") and (title["x"] + title["width"] <= exit_box["x"] or title["y"] >= exit_box["y"] + exit_box["height"]))
          page.screenshot(path=str(SCREENS / f"19-tela-cheia-{'retrato' if w < h else 'paisagem'}.png"))
          page.wait_for_timeout(3_300)
          check(f"{label}: controles somem com a música tocando", page.get_attribute("#stage-view", "data-fc") == "hidden")
          idx = current_index(page)
          page.locator("#lyrics .line").nth(2).tap()
          page.wait_for_timeout(100)
          check(f"{label}: com os controles escondidos, o 1º toque só mostra os controles (não pula de linha)",
                page.get_attribute("#stage-view", "data-fc") == "visible" and current_index(page) == idx, f"linha {idx} → {current_index(page)}")
          page.keyboard.press("Escape")
          page.wait_for_timeout(200)
          check(f"{label}: Esc sai (sem a API do navegador)", not focus_on(page) and page.is_visible(".stage-top") and state(page)["running"])
          page.tap(mini)
          page.wait_for_timeout(200)
          page.tap("#fc-next")
          page.wait_for_selector("#stage-title:has-text('Aquarela')")
          page.tap("#fc-next")
          page.wait_for_selector("#stage-title:has-text('Trem das Onze')")
          check(f"{label}: na música sem tempos, os botões viram a velocidade da rolagem",
                page.inner_text("#fc-minus .fc-amount") == "− vel." and page.text_content("#fc-plus").strip().startswith("+ vel."))
          speed0 = page.inner_text("#speed-value")
          page.tap("#fc-plus")
          check(f"{label}: '+ vel.' acelera a rolagem", page.inner_text("#speed-value") != speed0, f"{speed0} → {page.inner_text('#speed-value')}")
          page.tap("#fc-exit")
          page.wait_for_timeout(200)
          check(f"{label}: 'Sair da tela cheia' restaura a tela", not focus_on(page) and page.is_visible("#transport-scroll"))
          check(f"{label}: sem erros no console", not page.errors, "; ".join(page.errors))
          context.close()

      print("\n16) Minha estrada (simples): shows, lugares e financeiro")
      from datetime import date as _date
      ym = _date.today().strftime("%Y-%m")
      def wait_until(page, js, timeout=8000):
          # page.evaluate passa pelo protocolo do navegador (a CSP do site não bloqueia); wait_for_function não.
          end = time.time() + timeout / 1000
          while time.time() < end:
              if page.evaluate(js):
                  return True
              page.wait_for_timeout(100)
          raise AssertionError(f"esperei e não aconteceu: {js}")
      def submit(page, dlg="#area-dialog"):
          page.click(f"{dlg} button[type=submit]")
          page.wait_for_timeout(150)
      money = lambda t: t.replace(" ", " ")

      page = new_page(browser, sw=True)
      wait_until(page, "document.querySelector('#estrada-shows').textContent !== ''")
      check("tela inicial tem 'Minha estrada' (Shows, Lugares, Financeiro)", page.is_visible("#estrada") and page.inner_text("#estrada-shows") == "Registrar")
      run_axe(page, "tela inicial com Minha estrada")

      page.click("#go-lugares")
      page.wait_for_selector("#area-view:not([hidden]) #area-title")
      check("abre Lugares com o título em foco", page.inner_text("#area-title") == "Lugares" and page.evaluate("document.activeElement.id") == "area-title")
      check("lista vazia explica o que fazer", "Nenhum lugar cadastrado ainda" in page.inner_text("#area-content"))
      page.click("#place-new")
      page.wait_for_selector("#area-dialog[open]")
      page.fill("#pl-name", "Bar do Zé")
      page.select_option("#pl-uf", "SP")
      page.fill("#pl-city", "Cidade Inventada")
      submit(page)
      check("confere a cidade (lista do IBGE)", "Não encontrei a cidade" in page.inner_text("#area-dialog .field-error"))
      page.fill("#pl-city", "ourinhos")
      submit(page)
      check("lugar salvo com o nome certo da cidade", "Bar do Zé" in page.inner_text("#places-list") and "Ourinhos/SP · 0 shows" in page.inner_text("#places-list"))
      page.wait_for_selector(".map-dot")
      check("mapa com um ponto por cidade", page.locator(".map-dot").count() == 1 and page.locator(".map-uf").count() == 27)
      run_axe(page, "lugares com mapa")

      page.click("a[data-tab=shows]")
      page.click("#show-new")
      page.wait_for_selector("#area-dialog[open] #sh-date")
      page.fill("#sh-date", f"{ym}-05")
      page.click("#area-dialog button:has-text('Novo lugar')")
      page.wait_for_selector("#area-dialog-2[open]")
      page.fill("#pl-name", "Casamento Ana e Pedro")
      page.select_option("#pl-uf", "SP")
      page.fill("#pl-city", "Marília")
      submit(page, "#area-dialog-2")
      check("'Novo lugar' por cima do show volta com o lugar escolhido", page.evaluate("document.querySelector('#sh-place').selectedOptions[0].text") == "Casamento Ana e Pedro · Marília/SP" and page.input_value("#sh-date") == f"{ym}-05")
      page.fill("#sh-fee", "1.200")
      page.click("#area-dialog button:has-text('Adicionar músico')")
      page.fill(".mr-label >> nth=0", "João (violeiro)")
      page.fill(".mr-amount >> nth=0", "200")
      page.click("#area-dialog button:has-text('Adicionar músico')")
      page.fill(".mr-label >> nth=1", "Zeca (baterista)")
      page.fill(".mr-amount >> nth=1", "abc")
      submit(page)
      check("valor inválido é avisado", "inválido" in page.inner_text("#area-dialog .field-error"))
      page.fill(".mr-amount >> nth=1", "150,50")
      check("conta do show na hora", money(page.inner_text(".money-line")) == "Cachê R$ 1.200,00 − músicos R$ 350,50 = lucro R$ 849,50", money(page.inner_text(".money-line")))
      run_axe(page, "janela registrar show")
      submit(page)
      check("show na lista com cachê, músicos e lucro", "Cachê R$ 1.200,00 · músicos R$ 350,50 · lucro R$ 849,50" in money(page.inner_text("#shows-list")))
      page.click("#show-new")
      page.fill("#sh-date", f"{ym}-02")
      page.select_option("#sh-place", label="Bar do Zé · Ourinhos/SP")
      page.fill("#sh-fee", "400")
      page.click("#area-dialog button:has-text('Adicionar músico')")
      page.fill(".mr-label >> nth=0", "João")
      check("sugere nomes de músicos já usados", page.locator("#sh-names option[value='João (violeiro)']").count() == 1)
      page.fill(".mr-label >> nth=0", "João (violeiro)")
      page.fill(".mr-amount >> nth=0", "200")
      submit(page)
      run_axe(page, "lista de shows")

      page.click("a[data-tab=financeiro]")
      page.click("label[for=fin-mes]")
      summ = money(page.inner_text("#fin-summary"))
      check("financeiro do mês: recebido, pago aos músicos e lucro", "R$ 1.600,00" in summ and "R$ 550,50" in summ and "R$ 1.049,50" in summ, summ)
      check("gráfico do lucro: 12 meses, este mês com a barra cheia", page.locator(".col").count() == 12
            and page.evaluate("[...document.querySelectorAll('.col')].at(-1).querySelector('.col-bar').style.height") == "100%")
      run_axe(page, "financeiro")

      page.reload()
      page.wait_for_selector("#area-title")
      check("depois de recarregar, tudo continua lá", "R$ 1.049,50" in money(page.inner_text("#fin-summary")) or "R$ 1.049,50" in money(page.inner_text("#area-content")))
      page.click("a[data-tab=shows]")
      page.wait_for_selector("#shows-list")
      page.get_by_role("button", name=f"Excluir show de 02/{ym[5:]}/{ym[:4]}").click()
      page.click("#confirm-ok")
      page.wait_for_timeout(200)
      check("excluir show pede confirmação", page.locator("#shows-list li").count() == 1)
      page.click("#area-home")
      page.wait_for_selector("#search-view:not([hidden])")
      card = money(page.inner_text("#estrada"))
      check("'Início' volta e o cartão mostra os números", "1 registrado" in card and "2 lugares · 2 cidades" in card and "Lucro do mês: R$ 849,50" in card, card)

      page.set_viewport_size({"width": 390, "height": 844})
      for tab in ["shows", "lugares", "financeiro"]:
          page.goto(BASE + f"#/{tab}")
          page.wait_for_selector("#area-title")
          page.wait_for_timeout(300)
          check(f"celular: {tab} sem nada vazando para os lados", not page.evaluate("document.documentElement.scrollWidth > innerWidth"))
          page.screenshot(path=str(SCREENS / f"20-celular-{tab}.png"), full_page=True)
      wait_until(page, "navigator.serviceWorker.controller !== null")
      page.context.set_offline(True)
      page.goto(BASE + "#/lugares")
      page.wait_for_selector(".map-dot", timeout=8000)
      check("sem internet: Lugares abre com o mapa", page.locator(".map-dot").count() == 2)
      page.context.set_offline(False)
      check("sem erros no console", not page.errors, "; ".join(page.errors))
      page.context.close()

      print("\n17) Cópia automática na nuvem (com código de recuperação)")
      cloud_db = {}
      cloud_log = []
      def cloud_route(route, request):
          code = "".join(ch for ch in (request.headers.get("x-codigo") or "").upper() if ch.isalnum())
          cloud_log.append((request.method, code))
          if len(code) != 16:
              return route.fulfill(status=400, content_type="application/json", body='{"error":"codigo-invalido"}')
          if request.method == "PUT":
              cloud_db[code] = request.post_data
              return route.fulfill(status=200, content_type="application/json", body='{"ok":true,"savedAt":"2026-12-10T18:30:00.000Z"}')
          if code not in cloud_db:
              return route.fulfill(status=404, content_type="application/json", body='{"error":"nao-encontrado"}')
          return route.fulfill(status=200, content_type="application/json", body=cloud_db[code])

      page = new_page(browser)
      page.context.route("**/api/nuvem", cloud_route)
      page.wait_for_selector("#nuvem-status:not(:empty)")
      check("cópia na nuvem começa desligada e avisa do risco", "Desligada" in page.inner_text("#nuvem-status") and page.is_visible("#nuvem-ligar"))
      # Uma música no repertório e um lugar em Minha estrada
      search(page, "evidencias")
      page.locator(".result-save").first.click()
      save_dialog(page, ["modao"])
      page.wait_for_selector(".result-save[data-saved='true']")
      page.goto(BASE + "#/lugares")
      page.wait_for_selector("#place-new")
      page.click("#place-new")
      page.fill("#pl-name", "Bar do Zé")
      page.select_option("#pl-uf", "SP")
      page.fill("#pl-city", "Ourinhos")
      page.click("#area-dialog button[type=submit]")
      page.wait_for_timeout(200)
      page.click("#area-home")
      page.wait_for_selector("#search-view:not([hidden])")

      page.click("#nuvem-ligar")
      page.wait_for_selector("#nuvem-dialog[open]")
      code = page.inner_text("#nuvem-code-text")
      check("ao ligar, mostra o código de recuperação (16 caracteres)", re.fullmatch(r"[2-9A-HJKMNP-Z]{4}(-[2-9A-HJKMNP-Z]{4}){3}", code) is not None, code)
      run_axe(page, "janela do código")
      page.click("#nuvem-dialog .btn-primary")
      page.wait_for_timeout(500)
      norm = code.replace("-", "")
      check("faz a primeira cópia na hora", norm in cloud_db and "Ligada" in page.inner_text("#nuvem-status") and "tudo salvo" in page.inner_text("#nuvem-status"))
      saved = json.loads(cloud_db[norm])
      check("a cópia leva repertório (com a letra), preferências e lugares",
            "Evidências" in saved["repertoire"] and "syncedLyrics" in saved["repertoire"] and any(p["name"] == "Bar do Zé" for p in saved["estrada"]["places"].values()))
      puts_before = sum(1 for m, _ in cloud_log if m == "PUT")
      page.goto(BASE + "#/lugares")
      page.wait_for_selector("#place-new")
      page.click("#place-new")
      page.fill("#pl-name", "Clube")
      page.select_option("#pl-uf", "PR")
      page.fill("#pl-city", "Jacarezinho")
      page.click("#area-dialog button[type=submit]")
      page.wait_for_timeout(5000)
      check("mudou alguma coisa: salva sozinho (em poucos segundos)", sum(1 for m, _ in cloud_log if m == "PUT") == puts_before + 1
            and len(json.loads(cloud_db[norm])["estrada"]["places"]) == 2)

      # Limpa o navegador (como se a Amanda apagasse os dados do site)
      page.evaluate("""() => new Promise((res) => { localStorage.clear(); const r = indexedDB.deleteDatabase('letra-palco'); r.onsuccess = r.onerror = r.onblocked = () => res(); })""")
      page.goto(BASE)
      page.reload()
      page.wait_for_selector("#nuvem-status:not(:empty)")
      check("depois de limpar o navegador: tudo some (e a nuvem aparece desligada)", "Desligada" in page.inner_text("#nuvem-status") and "0 músicas" in page.inner_text("#rep-rail .sleeve[data-id='geral']"))
      page.click("#nuvem-recuperar")
      page.wait_for_selector("#nuvem-code-input")
      page.fill("#nuvem-code-input", "2222-2222-2222-2222")
      page.click("#nuvem-buscar")
      page.wait_for_timeout(400)
      check("código errado: avisa e não mexe em nada", "Não encontrei" in page.inner_text("#nuvem-restore-msg"))
      page.fill("#nuvem-code-input", code.lower().replace("-", " "))
      page.click("#nuvem-buscar")
      page.wait_for_selector("#confirm-dialog[open]")
      msg = page.inner_text("#confirm-message")
      check("mostra o que tem na cópia antes de recuperar", "1 música salva" in msg and "2 lugares" in msg, msg)
      page.click("#confirm-ok")
      page.wait_for_timeout(1500)
      page.wait_for_selector("#rep-rail .sleeve[data-id='geral']:has-text('1 música')")
      check("recuperou o repertório (com a letra e o estilo Modão)", "1 música" in page.inner_text("#rep-rail .sleeve[data-id='modao']"))
      check("recuperou os lugares", page.inner_text("#estrada-lugares").startswith("2 lugares"))
      check("continua salvando com o mesmo código", page.inner_text("#nuvem-status").startswith("Ligada"))
      page.click("#nuvem-codigo")
      check("'Ver código' mostra o mesmo código", page.inner_text("#nuvem-code-text") == code)
      page.click("#nuvem-dialog .btn-primary")
      page.context.set_offline(True)
      page.wait_for_timeout(200)
      check("sem internet: avisa que a cópia sai quando a conexão voltar", "sem internet" in page.inner_text("#nuvem-status"))
      page.context.set_offline(False)
      errs = [e for e in page.errors if "status of 404" not in e]  # o 404 do código errado é a resposta esperada
      check("sem erros no console (fora o 404 esperado do código errado)", not errs, "; ".join(errs))
      page.context.close()

      print("\n18) Repertórios por estilo (biblioteca, página de cada um, janelas)")
      page = new_page(browser)
      # Três músicas salvas pela versão ANTERIOR do app (sem estilos): nada pode se perder.
      old_songs = [
          {"key": "colada:a", "source": "colada", "title": "Amor de Violeiro", "artist": "Dupla A", "duration": 200, "plainLyrics": "Primeira da A\nSegunda da A", "offset": 1.5, "mode": None},
          {"key": "colada:b", "source": "colada", "title": "Bota no Toco", "artist": "Dupla B", "duration": 100, "plainLyrics": "Primeira da B\nSegunda da B", "offset": 0, "mode": None},
          {"key": "colada:c", "source": "colada", "title": "Coração de Pedra", "artist": "Dupla C", "duration": None, "plainLyrics": "Primeira da C", "offset": 0, "mode": None},
      ]
      page.evaluate("s => localStorage.setItem('letra-palco:repertorio:v1', JSON.stringify({version: 1, songs: s}))", old_songs)
      page.reload()
      page.wait_for_selector("#rep-rail .sleeve")
      check("tela inicial: cartões dos repertórios, Geral primeiro", page.get_attribute("#rep-rail .sleeve >> nth=0", "data-id") == "geral" and page.locator("#rep-rail .sleeve").count() == 11)
      page.click("#rep-ver-todos")
      page.wait_for_selector("#rep-view:not([hidden]) .sleeves")
      names = page.eval_on_selector_all("#rep-content .sleeve-name", "els => els.map(e => e.textContent)")
      check("biblioteca: Geral + os 10 estilos pedidos, na ordem", names == ["Repertório Geral", "Sertanejo", "Modão", "Sofrência", "Sertanejo Universitário", "Românticas", "Animadas", "Acústicas", "Forró", "Arrocha", "Piseiro"], str(names))
      geral_card = page.inner_text("#rep-content .sleeve[data-id='geral']")
      check("versão antiga: as 3 músicas continuam no Geral, com a duração estimada", "3 músicas" in geral_card and "≈ 8 min" in geral_card, geral_card)
      check("cada cartão tem ícone, quantidade e botão de opções", page.locator("#rep-content .sleeve .record-label svg").count() == 11 and page.locator("#rep-content .sleeve-more").count() == 11)
      check("o foco vai para o título da tela", page.evaluate("document.activeElement.id") == "rep-title")
      run_axe(page, "biblioteca de repertórios")

      # Novo repertório
      page.click(".rep-new")
      page.wait_for_selector("#rep-dialog[open] #rep-name")
      run_axe(page, "janela novo repertório")
      page.click("#rep-dialog button[type=submit]")
      check("nome vazio: avisa", "Escreva o nome" in page.inner_text("#rep-dialog .field-error"))
      page.fill("#rep-name", "sofrencia")
      page.click("#rep-dialog button[type=submit]")
      check("nome repetido (sem ligar para acento/maiúscula): avisa", "Já existe" in page.inner_text("#rep-dialog .field-error"))
      page.fill("#rep-name", "Festa junina")
      page.fill("#rep-desc", "Só para os shows de junho")
      page.click("label[for='rep-icon-fogueira']")
      page.click("#rep-dialog button[type=submit]")
      page.wait_for_selector("#rep-view:not([hidden]) .rep-empty")
      check("criou e abriu a página dele (vazia, com convite para adicionar)",
            page.inner_text("#rep-title") == "Festa junina" and "Só para os shows de junho" in page.inner_text(".rep-desc")
            and "ainda está vazio" in page.inner_text(".rep-empty") and location_hash(page) == "#/repertorios/festa-junina", location_hash(page))
      run_axe(page, "repertório vazio")

      # Adicionar músicas (sem cadastrar de novo)
      page.click(".rep-empty .btn-primary")
      page.wait_for_selector("#rep-dialog[open] .add-item")
      check("janela de adicionar lista as 3 músicas salvas", page.locator("#rep-dialog .add-item").count() == 3)
      page.click("#rep-dialog .add-item >> nth=0")
      page.click("#rep-dialog .add-item >> nth=1")
      check("tocou: marca e conta na hora", page.get_attribute("#rep-dialog .add-item >> nth=0", "aria-pressed") == "true"
            and page.inner_text("#rep-dialog .add-count") == "2 músicas em Festa junina")
      page.fill("#add-search", "coração")
      check("busca rápida dentro da janela", page.locator("#rep-dialog .add-list li:not([hidden])").count() == 1)
      run_axe(page, "janela adicionar músicas")
      page.click("#rep-dialog .btn-primary")
      page.wait_for_selector(".rep-songs .song")
      check("as 2 músicas entraram em Festa junina", setlist_titles(page) == ["Amor de Violeiro", "Bota no Toco"] and page.inner_text(".rep-stat-count") == "2 músicas")
      check("a música mostra a sincronia que já tinha", "sincronia +1,5 s" in page.inner_text(".song:nth-child(1) .song-meta"))
      run_axe(page, "página de um repertório")

      # A mesma música no Modão também
      open_rep(page, "modao")
      page.click(".rep-empty .btn-primary")
      page.wait_for_selector("#rep-dialog[open] .add-item")
      page.click("#rep-dialog .add-item >> nth=0")
      page.click("#rep-dialog .btn-primary")
      page.wait_for_selector(".rep-songs .song")
      check("'Amor de Violeiro' agora está no Modão também (sem duplicar o cadastro)",
            setlist_titles(page) == ["Amor de Violeiro"] and page.evaluate("JSON.parse(localStorage.getItem('letra-palco:repertorio:v1')).songs.length") == 3)

      # Editar a música (letra, tom, duração, observações) num lugar só
      page.click(".song:nth-child(1) .song-more")
      page.wait_for_selector("#rep-sheet[open]")
      run_axe(page, "opções da música")
      page.click("#rep-sheet .sheet-action:has-text('Editar música')")
      page.wait_for_selector("#rep-dialog[open] #song-lyrics")
      run_axe(page, "janela editar música")
      page.fill("#song-lyrics", "Letra nova da A\nSegunda nova")
      page.select_option("#song-tom", "G")
      page.fill("#song-duration", "3:7")
      page.click("#rep-dialog button[type=submit]")
      check("duração inválida: avisa como escrever", "minutos:segundos" in page.inner_text("#rep-dialog .field-error"))
      page.fill("#song-duration", "3:45")
      page.fill("#song-notes", "Começa à capela")
      page.click("#rep-dialog button[type=submit]")
      page.wait_for_selector("#rep-dialog", state="hidden")
      check("avisa que mudou em todos os repertórios", "Geral e em 2 outros repertórios" in page.text_content("#toast"), page.text_content("#toast"))
      meta = page.inner_text(".song:nth-child(1)")
      check("o bloco da música mostra tom, duração e observação", "Tom G" in meta and "3:45" in meta and "Começa à capela" in meta, meta)
      open_rep(page, "festa-junina")
      check("…e aparece igual em Festa junina", "Tom G" in page.inner_text(".song:nth-child(1)"))
      page.click(".rep-start")
      page.wait_for_selector("#stage-view:not([hidden])")
      first_line = page.inner_text("#lyrics .line >> nth=0")
      check("no palco: letra editada, tom à vista e crédito certo", first_line == "Letra nova da A" and page.is_visible("#stage-tom") and page.inner_text("#stage-tom-value") == "G", first_line)
      check("anterior/próxima andam dentro de Festa junina (1/2)", "1/2" in page.inner_text("#song-pos") and "Festa junina" in page.get_attribute("#song-nav", "aria-label"))
      page.click("#btn-next-song")
      page.wait_for_selector("#stage-title:has-text('Bota no Toco')")
      check("'Próxima' vai para a 2ª de Festa junina (2/2) e para ali", "2/2" in page.inner_text("#song-pos") and page.is_disabled("#btn-next-song"))
      page.click("#btn-back")
      page.wait_for_selector("#rep-view:not([hidden]) .rep-songs")
      check("voltar do palco: volta para Festa junina, com o foco na música", location_hash(page) == "#/repertorios/festa-junina"
            and page.evaluate("document.activeElement.closest('.song')?.dataset.key") == "colada:b")

      # Renomear Modão → Modão Sertanejo
      page.goto(BASE + "#/repertorios")
      page.wait_for_selector("#rep-view:not([hidden]) .sleeves")
      page.click("#rep-content .sleeve[data-id='modao'] .sleeve-more")
      page.wait_for_selector("#rep-sheet[open]")
      check("os estilos têm 'Excluir repertório' nas opções", page.locator("#rep-sheet .sheet-action:has-text('Excluir')").count() == 1)
      page.click("#rep-sheet .sheet-action:has-text('Editar nome')")
      page.wait_for_selector("#rep-dialog[open] #rep-name")
      page.fill("#rep-name", "Modão Sertanejo")
      page.click("#rep-dialog button[type=submit]")
      page.wait_for_selector("#rep-content .sleeve[data-id='modao'] .sleeve-name:has-text('Modão Sertanejo')")
      check("renomeou sem perder a música", "1 música" in page.inner_text("#rep-content .sleeve[data-id='modao']"))
      page.reload()
      page.wait_for_selector("#rep-view:not([hidden]) .sleeves")
      check("o nome novo continua depois de recarregar", page.inner_text("#rep-content .sleeve[data-id='modao'] .sleeve-name") == "Modão Sertanejo")
      page.click("#rep-content .sleeve[data-id='geral'] .sleeve-more")
      page.wait_for_selector("#rep-sheet[open]")
      check("o Repertório Geral não tem a opção de excluir", page.locator("#rep-sheet .sheet-action:has-text('Excluir')").count() == 0)
      page.keyboard.press("Escape")

      # Ordem dos repertórios
      page.click(".rep-organize")
      check("organizar mostra subir/descer nos estilos (o Geral fica fixo)", page.locator("#rep-content .sleeve[data-id='geral'] [data-role='up']").count() == 0
            and page.is_visible("#rep-content .sleeve[data-id='sofrencia'] [data-role='up']"))
      page.click("#rep-content .sleeve[data-id='sofrencia'] [data-role='up']")
      order = page.eval_on_selector_all("#rep-content .sleeve", "els => els.map(e => e.dataset.id)")[:4]
      check("Sofrência subiu (e o foco ficou no botão)", order == ["geral", "sertanejo", "sofrencia", "modao"]
            and page.evaluate("document.activeElement.closest('.sleeve')?.dataset.id") == "sofrencia", str(order))
      page.click(".rep-organize")
      check("a ordem nova aparece também na tela inicial", page.eval_on_selector_all("#rep-rail .sleeve", "els => els.map(e => e.dataset.id)")[:4] == ["geral", "sertanejo", "sofrencia", "modao"])

      # Duplicar
      page.click("#rep-content .sleeve[data-id='modao'] .sleeve-more")
      page.click("#rep-sheet .sheet-action:has-text('Duplicar')")
      page.wait_for_selector("#rep-content .sleeve-name:has-text('Modão Sertanejo (cópia)')")
      copy_id = page.evaluate("[...document.querySelectorAll('#rep-content .sleeve')].find(e => e.textContent.includes('(cópia)')).dataset.id")
      check("duplicou com as músicas (e o Geral continua com 3)", "1 música" in page.inner_text(f"#rep-content .sleeve[data-id='{copy_id}']") and "3 músicas" in page.inner_text("#rep-content .sleeve[data-id='geral']"))

      # Excluir com confirmação
      page.click(f"#rep-content .sleeve[data-id='{copy_id}'] .sleeve-more")
      page.click("#rep-sheet .sheet-action:has-text('Excluir')")
      page.wait_for_selector("#confirm-dialog[open]")
      check("excluir pede confirmação e explica que as músicas ficam", "continua salva" in page.inner_text("#confirm-message"), page.inner_text("#confirm-message"))
      page.click("#confirm-cancel")
      check("cancelar não exclui", page.locator(f"#rep-content .sleeve[data-id='{copy_id}']").count() == 1)
      page.click(f"#rep-content .sleeve[data-id='{copy_id}'] .sleeve-more")
      page.click("#rep-sheet .sheet-action:has-text('Excluir')")
      page.click("#confirm-ok")
      page.wait_for_timeout(200)
      check("confirmou: excluiu", page.locator(f"#rep-content .sleeve[data-id='{copy_id}']").count() == 0 and "foi excluído" in page.text_content("#toast"))

      # Busca rápida na biblioteca
      page.fill("#rep-search", "festa")
      check("buscar 'festa' mostra só Festa junina", page.locator("#rep-content .sleeve:not([hidden])").count() == 1)
      page.fill("#rep-search", "bota")
      check("buscar uma música mostra onde ela está", "Bota no Toco" in page.inner_text(".rep-found") and "Festa junina" in page.inner_text(".rep-found"))
      page.fill("#rep-search", "")

      # Busca e "tirar" dentro de um repertório
      open_rep(page, "festa-junina")
      page.fill("#rep-search", "bota")
      check("busca dentro do repertório filtra as músicas", page.locator(".rep-songs .song:not([hidden])").count() == 1)
      page.fill("#rep-search", "")
      page.click(".rep-organize")
      page.click(".song:nth-child(1) [data-role='remove']")
      page.wait_for_timeout(400)
      check("'Tirar' tira só deste repertório (a música continua no Geral)", setlist_titles(page) == ["Bota no Toco"] and page.evaluate("window.__letraPalco.repertoire.size") == 3)

      # Música já salva: o botão "Salva" do palco escolhe os repertórios dela
      open_rep(page, "geral")
      page.click(".song:nth-child(3) [data-role='open']")
      page.wait_for_selector("#stage-view:not([hidden])")
      page.click("#btn-save")
      page.wait_for_selector("#rep-dialog[open]")
      check("'Salva' abre 'Repertórios desta música'", page.inner_text("#rep-dialog-title") == "Repertórios desta música")
      page.click("label[for='pick-forro']")
      page.click("#rep-dialog button[type=submit]")
      page.wait_for_timeout(200)
      check("…e coloca a música no Forró", page.evaluate("window.__letraPalco.repertoire.listsOf('colada:c')") == ["forro"])
      page.click("#btn-back")
      page.wait_for_selector("#rep-view:not([hidden])")

      # Adicionar música nova a partir de um estilo (busca → salvar já marcado)
      open_rep(page, "arrocha")
      page.click(".rep-empty .btn-primary")
      page.wait_for_selector("#rep-dialog[open]")
      page.click("#rep-dialog .btn-secondary:has-text('Buscar música nova')")
      page.wait_for_selector("#search-view:not([hidden])")
      check("foi para a busca avisando que as músicas entram em Arrocha", page.is_visible("#rep-pending") and "Arrocha" in page.inner_text("#rep-pending"))
      search(page, "aquarela")
      page.click(".result-save >> nth=0")
      page.wait_for_selector("#rep-dialog[open]")
      check("na janela de salvar, Arrocha já vem marcado", page.is_checked("#pick-arrocha"))
      page.click("#rep-dialog button[type=submit]")
      page.wait_for_selector(".result-save[data-saved='true']")
      page.click("#rep-pending a")
      page.wait_for_selector("#rep-view:not([hidden]) .rep-songs")
      check("a música nova está em Arrocha e o aviso sumiu", setlist_titles(page) == ["Aquarela"] and page.is_hidden("#rep-pending"))

      # Celular: nada vaza, botões grandes
      page.set_viewport_size({"width": 390, "height": 844})
      for h in ["#/repertorios", "#/repertorios/festa-junina", "#/repertorios/geral"]:
          page.goto(BASE + h)
          page.wait_for_selector("#rep-view:not([hidden]) #rep-title")
          page.wait_for_timeout(200)
          overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
          small = page.evaluate("""() => [...document.querySelectorAll('#rep-view button, #rep-view a')]
              .filter(b => b.offsetParent)
              .map(b => { const r = b.getBoundingClientRect(); return [b.className, Math.round(r.width), Math.round(r.height)]; })
              .filter(([c, w, h]) => !c.includes('sleeve-link') && (w < 44 || h < 44))""")
          check(f"celular {h}: nada vaza e botões ≥ 44 px", not overflow and not small, str(small))
      page.screenshot(path=str(SCREENS / "18-repertorios-celular.png"), full_page=True)
      errs = [e for e in page.errors]
      check("sem erros no console", not errs, "; ".join(errs))
      page.context.close()

      print("\n19) Músicas já tocadas no show")
      page = new_page(browser)
      three = [
          {"key": f"colada:{c}", "source": "colada", "title": t, "artist": "Dupla", "duration": 180, "plainLyrics": "Linha um\nLinha dois", "offset": 0, "mode": None}
          for c, t in [("a", "Primeira"), ("b", "Segunda"), ("c", "Terceira")]
      ]
      page.evaluate("s => localStorage.setItem('letra-palco:repertorio:v1', JSON.stringify({version: 1, songs: s}))", three)
      page.reload()
      page.evaluate("() => ['colada:a','colada:b','colada:c'].forEach(k => window.__letraPalco.repertoire.addToList('modao', k))")
      open_rep(page, "modao")
      check("no começo, nada marcado e sem botão de limpar", page.locator(".song.is-played").count() == 0 and page.locator(".rep-clear-played").count() == 0)
      page.click(".rep-start")
      page.wait_for_selector("#stage-view:not([hidden])")
      page.click("#btn-scroll")
      page.wait_for_timeout(200)
      page.click("#btn-scroll")
      page.click("#btn-next-song")
      page.wait_for_selector("#stage-title:has-text('Segunda')")
      page.click("#btn-back")
      page.wait_for_selector("#rep-view:not([hidden]) .rep-songs")
      check("apertou Rolar: a 1ª ficou marcada como tocada", "Tocada" in page.inner_text(".song:nth-child(1)") and page.locator(".song.is-played").count() == 1)
      check("só abrir (sem apertar Iniciar/Rolar) não marca a 2ª", "Tocada" not in page.inner_text(".song:nth-child(2)"))
      check("o resumo mostra 'Tocadas: 1 de 3'", "Tocadas: 1 de 3" in page.inner_text(".rep-stats"))
      run_axe(page, "repertório com música tocada")
      open_rep(page, "geral")
      check("tocada no Modão aparece tocada no Geral também", "Tocada" in page.inner_text(".song:nth-child(1)"))
      page.click(".song:nth-child(3) .song-more")
      page.click("#rep-sheet .sheet-action:has-text('Marcar como tocada')")
      page.wait_for_timeout(200)
      check("dá para marcar na mão (opções da música)", "Tocada" in page.inner_text(".song:nth-child(3)") and "Tocadas: 2 de 3" in page.inner_text(".rep-stats"))
      page.click(".song:nth-child(3) .song-more")
      page.click("#rep-sheet .sheet-action:has-text('Desmarcar')")
      page.wait_for_timeout(200)
      check("…e desmarcar", "Tocada" not in page.inner_text(".song:nth-child(3)"))
      page.reload()
      page.wait_for_selector("#rep-view:not([hidden]) .rep-songs")
      check("a marca continua depois de recarregar (o app fechou no meio do show)", "Tocada" in page.inner_text(".song:nth-child(1)"))
      page.click(".rep-clear-played")
      page.wait_for_timeout(200)
      check("'Limpar tocadas' tira as marcas e o botão some", page.locator(".song.is-played").count() == 0 and page.locator(".rep-clear-played").count() == 0
            and "Pronto para o próximo show" in page.text_content("#toast"))
      # Marca de 13 horas atrás (show de ontem): some sozinha
      page.evaluate("() => localStorage.setItem('letra-palco:tocadas:v1', JSON.stringify({marks: {'colada:a': Date.now() - 13 * 3600 * 1000}}))")
      page.reload()
      page.wait_for_selector("#rep-view:not([hidden]) .rep-songs")
      check("marcas do show de ontem somem sozinhas", page.locator(".song.is-played").count() == 0)
      errs = [e for e in page.errors]
      check("sem erros no console", not errs, "; ".join(errs))
      page.context.close()

      print("\n20) Velocidade da letra (quando ela canta mais rápido que a gravação)")
      page = new_page(browser, clock=True)
      search(page, "evidencias", clock=True)
      page.click(".result >> nth=0")
      page.wait_for_selector("#stage-view:not([hidden])")
      opts = page.eval_on_selector_all("#rate option", "els => els.map(e => e.textContent.trim())")
      check("opções de velocidade: 0,75× a 1,5×", opts == ["0,75×", "0,9×", "1×", "1,1×", "1,25×", "1,5×"], str(opts))
      check("começa em 1×, visível, com o nome 'Velocidade'",
            page.input_value("#rate") == "1" and page.is_visible("#rate") and "Velocidade" in page.inner_text("label[for='rate']"))
      check("sem destaque em 1×", page.get_attribute("#rate", "data-changed") == "false")
      page.click("#btn-play")
      page.clock.run_for(10_000)
      t0 = state(page)["lyricTime"]
      page.select_option("#rate", "1.25")
      check("escolher 1,25× avisa na tela", page.inner_text("#toast") == "Velocidade da letra: 1,25×", page.inner_text("#toast"))
      check("a letra não pula na hora de mudar", abs(state(page)["lyricTime"] - t0) < 0.05, f"{state(page)['lyricTime'] - t0:.3f}")
      page.clock.run_for(8_000)
      t1 = state(page)["lyricTime"]
      check("em 1,25×: 8 s de relógio andam 10 s de letra", abs((t1 - t0) - 10) < 0.1, f"{t1 - t0:.2f}")
      check("o controle fica destacado fora de 1×", page.get_attribute("#rate", "data-changed") == "true")
      page.clock.run_for(1000)
      page.locator("#lyrics .line").nth(20).click()
      page.clock.run_for(100)
      ta = state(page)["lyricTime"]
      page.clock.run_for(4_000)
      tb = state(page)["lyricTime"]
      check("tocar na linha que está cantando continua em 1,25×", abs((tb - ta) - 5) < 0.1, f"{tb - ta:.2f}")
      page.click("#btn-sync-plus")
      check("o ajuste de sincronia continua funcionando junto", page.inner_text("#sync-offset") == "+0,5 s" and state(page)["rate"] == 1.25)
      page.click("#btn-sync-minus")
      page.click("#btn-restart")
      check("Reiniciar mantém a velocidade", page.input_value("#rate") == "1.25" and state(page)["rate"] == 1.25)
      check("'Começa em' conta segundos de verdade (12,3 s ÷ 1,25 → 10 s)", page.inner_text("#next-in") == "Começa em 10 s", page.inner_text("#next-in"))
      page.keyboard.press("f")
      page.wait_for_selector("#focus-controls:not([hidden])")
      check("na tela cheia também dá para mudar a velocidade", page.is_visible("#fc-rate") and page.input_value("#fc-rate") == "1.25")
      page.select_option("#fc-rate", "1.1")
      check("mudar na tela cheia muda a de baixo também", state(page)["rate"] == 1.1 and page.input_value("#rate") == "1.1")
      page.keyboard.press("Escape")
      run_axe(page, "palco com velocidade da letra")
      errs = [e for e in page.errors]
      check("sem erros no console", not errs, "; ".join(errs))
      page.context.close()

      page = new_page(browser)
      search(page, "evidencias")
      page.click(".result >> nth=0")
      page.wait_for_selector("#stage-view:not([hidden])")
      page.select_option("#rate", "1.25")
      page.click("#btn-save")
      save_dialog(page)
      saved_rate = lambda: page.evaluate("JSON.parse(localStorage.getItem('letra-palco:repertorio:v1')).songs.find(s => s.title === 'Evidências').rate")
      check("salvar no repertório guarda a velocidade escolhida (1,25×)", saved_rate() == 1.25, str(saved_rate()))
      page.select_option("#rate", "1.5")
      check("mudar numa música salva já guarda (1,5×)", saved_rate() == 1.5, str(saved_rate()))
      page.click("#btn-back")
      page.wait_for_selector("#search-view:not([hidden])")
      search(page, "aquarela toquinho")
      page.click(".result >> nth=0")
      page.wait_for_selector("#stage-title:has-text('Aquarela')")
      check("outra música começa em 1× (cada música tem a sua)", page.input_value("#rate") == "1" and state(page)["rate"] == 1)
      page.click("#btn-back")
      open_rep(page)
      metas = page.eval_on_selector_all(".song-meta", "els => els.map(e => e.textContent)")
      check("a lista do repertório mostra 'velocidade 1,5×'", any("velocidade 1,5×" in m for m in metas), str(metas))
      page.click(".song:has-text('Evidências') [data-role='open']")
      page.wait_for_selector("#stage-title:has-text('Evidências')")
      check("ao reabrir, volta em 1,5×", page.input_value("#rate") == "1.5" and state(page)["rate"] == 1.5)
      page.click("#btn-back")
      page.wait_for_selector("#rep-view:not([hidden])")
      page.evaluate("h => { location.hash = h }", "#/")
      page.wait_for_selector("#search-view:not([hidden])")
      search(page, "trem das onze adoniran")
      page.click(".result[data-id='10727799']")
      page.wait_for_selector("#transport-scroll:not([hidden])")
      page.keyboard.press("f")
      page.wait_for_selector("#focus-controls:not([hidden])")
      check("letra sem tempos (rolagem): sem a opção de velocidade da letra", page.is_hidden("#rate") and page.is_hidden("#fc-rate"))
      page.keyboard.press("Escape")
      errs = [e for e in page.errors]
      check("sem erros no console", not errs, "; ".join(errs))
      page.context.close()

      for name, (w, h) in {"celular-pequeno": (360, 640), "celular-paisagem": (844, 390), "tablet-paisagem": (1180, 820)}.items():
          page = new_page(browser, viewport=(w, h), has_touch=True, is_mobile=w < 600)
          search(page, "evidencias")
          page.click(".result >> nth=0")
          page.wait_for_selector("#stage-view:not([hidden])")
          box = page.evaluate("""() => { const r = document.querySelector('#rate').getBoundingClientRect();
              return { w: Math.round(r.width), h: Math.round(r.height), inside: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight } }""")
          overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
          check(f"{name} {w}x{h}: velocidade visível, ≥ 48 px, sem rolagem lateral", box["inside"] and box["h"] >= 48 and box["w"] >= 48 and not overflow, str(box))
          if name == "celular-pequeno":
              page.tap("#btn-play")
              page.tap("#btn-focus-mini")
              page.wait_for_selector("#focus-controls:not([hidden])")
              bar = page.locator("#focus-controls").bounding_box()
              check("tela cheia no celular: velocidade e tamanho da letra na mesma linha (barra baixa)", bar["height"] <= 130, f"{bar['height']:.0f}px")
              r = page.locator("#fc-rate").bounding_box()
              page.wait_for_timeout(3_300)
              check("tela cheia: controles somem com a música tocando", page.get_attribute("#stage-view", "data-fc") == "hidden")
              page.touchscreen.tap(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
              page.wait_for_timeout(100)
              check("o toque que só mostra os controles não abre a velocidade (mesmo caindo em cima dela)",
                    page.get_attribute("#stage-view", "data-fc") == "visible" and page.evaluate("document.activeElement?.id") != "fc-rate",
                    page.evaluate("document.activeElement?.id"))
              page.keyboard.press("Escape")
          if name == "tablet-paisagem":
              page.tap("#btn-play")
              page.tap("#rate")
              page.select_option("#rate", "1.25")
              page.wait_for_timeout(100)
              check("depois de escolher com o dedo, o pedal volta a passar as linhas",
                    page.evaluate("document.activeElement?.id") != "rate", page.evaluate("document.activeElement?.id"))
              before = current_index(page)
              page.keyboard.press("PageDown")
              check("…PageDown avança uma linha (não muda a velocidade)", current_index(page) == before + 1 and page.input_value("#rate") == "1.25",
                    f"{before} → {current_index(page)}, {page.input_value('#rate')}")
              page.screenshot(path=str(SCREENS / "20-velocidade-tablet.png"))
          page.context.close()

      browser.close()



try:
    main()
finally:
    server.terminate()

failed = [r for r in RESULTS if not r[1]]
print(f"\n{len(RESULTS) - len(failed)} de {len(RESULTS)} verificações passaram.")
sys.exit(1 if failed else 0)
