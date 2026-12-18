#!/usr/bin/env bash
# precisa-publicar.sh — A Netlify roda isto antes de montar o site ("ignore" do netlify.toml).
#
#   sai com 0  → PULA a publicação (não gasta os 15 créditos)
#   sai com 1  → publica
#
# Pula quando só mudou o que não vai para o site: testes, documentação (*.md),
# e o que é só da outra edição (edicoes/ e painel/ para o site da Amanda;
# foto/logo e js/edicao.js da Amanda para o site padrão).
# Na dúvida, publica: primeira vez, cache perdido, publicação manual ou commit desconhecido.
set -u

anterior="${CACHED_COMMIT_REF:-}"
atual="${COMMIT_REF:-}"
edicao="${LETRA_EDICAO:-amanda}"

if [ -z "$anterior" ] || [ -z "$atual" ] || [ "$anterior" = "$atual" ]; then
  echo "Letra Palco: sem publicação anterior para comparar. Publicando."
  exit 1
fi
if ! git cat-file -e "${anterior}^{commit}" 2>/dev/null; then
  echo "Letra Palco: não achei a publicação anterior (${anterior}). Publicando."
  exit 1
fi

fora=(':(exclude)tests' ':(exclude)*.md' ':(exclude).gitignore' ':(exclude)LICENSE')
if [ "$edicao" = "amanda" ]; then
  fora+=(':(exclude)edicoes' ':(exclude)painel')
else
  fora+=(':(exclude)brand' ':(exclude)js/edicao.js')
fi

# git diff: 0 = nada mudou no que importa; 1 = mudou; outro = erro (aí publica).
if git diff --quiet "$anterior" "$atual" -- . "${fora[@]}"; then
  echo "Letra Palco (${edicao}): só mudaram testes, documentação ou a outra edição. Não precisa publicar."
  exit 0
fi
echo "Letra Palco (${edicao}): o app mudou. Publicando."
exit 1
