# Hunter's Prey — Colossus Slayer

Desde a versão 0.6.0, o módulo automatiza **Assassino de Colossos / Colossus Slayer**, a opção de Hunter's Prey que acrescenta 1d8 contra criaturas feridas. A característica deve estar **na ficha do atacante**. Não exige Hunter's Mark nem concentração.

## Uso

1. Tenha a característica na ficha como item de tipo `feat` e mantenha um mestre conectado, com socketlib ativo.
2. Se o item for apenas **Hunter's Prey / Presa do Caçador**, no primeiro ataque elegível o módulo pergunta se você escolheu **Colossus Slayer**. A resposta fica salva. Recusar desativa essa automação para as outras opções; fechar a janela não salva escolha.
3. Um item específico **Colossus Slayer / Assassino de Colossos** é reconhecido diretamente. Para nome personalizado, use **Combate → Hunter's Prey — Colossus Slayer / Assassino de Colossos** na característica.
4. Inicie o combate no rastreador, marque um único alvo e faça um ataque com arma pelo Midi-QOL. Se acertar e o alvo já estiver com **PV atuais abaixo dos máximos**, o módulo acrescenta **1d8 do tipo de dano principal da arma**. Críticos usam a configuração de dados críticos do sistema.

PV temporários não influenciam a comparação. PV atuais acima do máximo não qualificam. O estado do alvo é capturado antes de aplicar o dano: acertar um alvo com PV cheios não ativa o bônus nesse ataque, mesmo que ele fique ferido depois. Uma rerrolagem desse mesmo dano não muda essa decisão.

## Uma vez por turno, não por rodada

O registro usa o combate, a rodada e o turno atual, por atacante, compartilhado entre todos os seus alvos. Exemplo:

- Seu primeiro acerto contra alvo ferido no seu turno: **+1d8**.
- Seu segundo acerto no mesmo turno, mesmo em outro alvo: **sem outro 1d8**.
- Você faz um ataque de oportunidade no turno do inimigo: **pode receber +1d8 novamente**.
- Outro ataque no mesmo turno desse inimigo: **sem novo uso**.
- Seu turno na rodada seguinte: **novo uso disponível**.

Não é necessário que o atacante seja o combatente ativo. Erros, falhas críticas, magias sem ataque com arma, alvos com PV cheios e respostas negativas à confirmação de acerto não gastam o uso. Se o Midi estiver em acerto manual, o módulo usa a mesma confirmação já utilizada pelas marcas.

O mestre ativo serializa os pedidos e salva o registro nas flags do ator, incluindo atores sintéticos. Recarregar a página não zera o uso. Voltar o rastreador para um turno já usado também não libera outro bônus. Rerrolar o mesmo workflow substitui seu dado adicional, sem gastar outro uso. Uma falha ao incluir um bônus novo devolve a reserva.

**Fora de combate:** não há turno confiável para controlar o limite; o módulo avisa e deixa o bônus manual. O rastreador deve corresponder ao combate sendo resolvido. Em rolagens coletivas, faça um ataque por alvo. A partir da 0.7.0, a função opcional de [ataques de oportunidade](OPPORTUNITY.md) oferece a arma e controla a reação separadamente.

O uso é registrado quando o bônus entra na rolagem, não quando o mestre confirma a alteração dos PV. Desfazer dano pelo Midi não desfaz automaticamente esse registro. Um encerramento inesperado do cliente depois da reserva pode manter o uso consumido; nesses casos, o mestre deve resolver o bônus manualmente. Nenhum PV é alterado diretamente por esta integração.

## Nomes reconhecidos

O identificador inglês original funciona independentemente da tradução do nome. Há reconhecimento por nome nos seis idiomas abaixo; os dez idiomas anunciados para magias continuam sendo uma cobertura separada.

| Idioma | Característica com escolha | Opção de dano |
|---|---|---|
| Inglês | Hunter's Prey | Colossus Slayer |
| Português | Presa do Caçador; Presa do Predador | Assassino de Colossos; Matador de Colossos; Caçador de Colossos |
| Espanhol | El cazador y la presa | Azote de colosos |
| Francês | Proie du chasseur | Goût du sang |
| Alemão | Beute des Jägers | Kolossschlächter |
| Italiano | Preda del cacciatore | Sterminatore di colossi |

Também aceita títulos combinados, como **Presa do Caçador: Assassino de Colossos**, e diferenças de acentuação, pontuação e maiúsculas. Os nomes identificam este efeito de dano comum às versões 2014/2024; **Superior Hunter's Prey, Horde Breaker e as demais opções não recebem esse bônus**.

Ao trocar a opção de Hunter's Prey após descansar, atualize **Combate → Desativado** ou escolha novamente Colossus Slayer. Não mantenha simultaneamente itens antigos de opções que o personagem não possui mais. Não role também a atividade manual de 1d8 que acompanha a característica no compêndio, nem uma macro/premade equivalente, para evitar dano duplicado.

## Fontes e testes

- [Regras oficiais de Hunter's Prey, 2024](https://www.dndbeyond.com/sources/dnd/br-2024/character-classes).
- [Estrutura do item no sistema D&D 5e](https://github.com/foundryvtt/dnd5e/blob/release-6.0.6/packs/_source/classes24/ranger/subclass-features/hunter/hunters-prey.yml): a atividade de dano incluída não identifica por si só qual opção o jogador escolheu.
- Traduções oficiais: SRD 5.2.1 em [espanhol](https://media.dndbeyond.com/compendium-images/srd/5.2/SP_SRD_CC_v5.2.1.pdf), [francês](https://media.dndbeyond.com/compendium-images/srd/5.2/FR_SRD_CC_v5.2.1.pdf), [alemão](https://media.dndbeyond.com/compendium-images/srd/5.2/DE_SRD_CC_v5.2.1.pdf) e [italiano](https://media.dndbeyond.com/compendium-images/srd/5.2/IT_SRD_CC_v5.2.1.pdf).
- Português: variantes de compatibilidade e [tradução comunitária Sombra e Luz do SRD](https://sombraluz.com.br/livros/regras-srd/pdf), que usa Caçador de Colossos. Nem todo alias é uma tradução oficial da Wizards.

Na versão 0.6.0, 134 testes locais de lógica e integração simulada no módulo, cobrindo turno próprio e de terceiros, alvos distintos, pedidos simultâneos, PV cheios/feridos, crítico, rerrolagem, seleção da opção e autorização. Ainda requer validação em sessão real do Foundry.
