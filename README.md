# Bora jogar o quê?

Marque quem vai jogar e veja os jogos que a turma tem em comum, o que falta comprar e quem pode convidar pelo Remote Play. Junta as bibliotecas da Steam, da Epic e da GOG.

Roda só no seu computador, sem instalar pacotes.

## Como usar

1. Instale o [Node.js](https://nodejs.org) 20.12 ou mais novo.
2. Pegue a sua [chave da Steam](https://steamcommunity.com/dev/apikey). É grátis e pessoal.
3. No Windows, abra o `iniciar.bat`. Em outros sistemas, rode `npm start` e abra <http://localhost:4321>.
4. Clique em **Chave da Steam**, cole a chave e adicione a turma pelo link do perfil ou pelo código de amigo.

Se preferir, copie `.env.example` para `.env` e coloque a chave lá.

## De onde vêm os jogos

| Loja | Como |
|---|---|
| Steam | Pela chave. O perfil precisa estar com "Detalhes dos jogos" público |
| GOG | Pelo nome de usuário, com o perfil público |
| Epic | Cada pessoa entra na própria conta e cola o código que a Epic mostra |
| Outras | Escrevendo os nomes, um por linha |

**Sobre a Epic:** o código dá acesso à conta, então nunca mande para ninguém. O programa usa o código uma vez para ler a lista, pede para a Epic encerrar o acesso e não grava nada do login. Esse caminho não é oficial e pode parar de funcionar.

## Seus dados

A chave, as pessoas e os jogos ficam no seu computador, no `.env` e na pasta `data/`. Os dois estão no `.gitignore`. O programa só atende o próprio computador e só fala com as lojas.

## Desejados

A aba **Desejados** junta a lista de desejos da Steam de quem estiver marcado, com o preço e o desconto do momento. A pessoa precisa deixar o perfil da Steam público. As listas da Epic e da GOG não entram.

## Quantos cabem em cada jogo

Nenhuma loja informa o limite de jogadores. No cartão, clique em **Quantos cabem?**, confira na página do jogo e escreva o número. Daí em diante o programa avisa quando a turma não cabe.

Os números ficam em `limites.json`, uma linha por jogo e sem nada pessoal. Dá para mandar o arquivo para um amigo ou contribuir com ele aqui no projeto.

## Testes

```
npm test
```

## Créditos

- Leitura da biblioteca da Epic baseada no [Legendary](https://github.com/legendary-gl/legendary). O identificador que aparece em `lib/stores.mjs` é o do launcher da Epic, público, e não é uma senha pessoal.
- Ícones: [Phosphor Icons](https://phosphoricons.com) (MIT, texto em `LICENCA-ICONES.txt`) e [Simple Icons](https://simpleicons.org) (CC0).

## Licença

[MIT](LICENSE).

Projeto de fã, sem ligação com a Valve, a Epic Games ou a GOG. Marcas e capas são dos seus donos.
