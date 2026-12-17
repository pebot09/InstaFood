# InstaFood

App (PWA) para navegar pelas receitas salvas do Instagram e escolher o que cozinhar.

- **Receitas** — busca em linguagem natural ("frango rápido sem forno", "japonês barato", "até 30 min"), ordenação e agrupamento por tipo, culinária, proteína, tempo, custo, dificuldade, completude, equipamento, autor…
- **Decidir** — sugestões com o porquê, duelo entre 8 receitas, roleta.
- **Geladeira** — informe o que tem em casa e veja o que dá pra fazer e o que falta.
- **Diário** — fila "quero fazer", favoritas, histórico com notas.
- Modo cozinha (passo a passo, tela sempre acesa), timers tocáveis nos passos, lista de compras.

## Dados
- `data/source/receitas.md` — arquivo original das fichas.
- `tools/curation.tsv` — classificação manual (culinária, proteína, tipo, tempo ativo, espera).
- `data/recipes.json` — gerado com `node tools/build-data.mjs`.
- `data/user.json` — suas marcações e receitas adicionadas; gravado pelo app via API do GitHub (configure um token em **Ajustes**).

## Publicar
Settings → Pages → Deploy from a branch → `main` / root.
