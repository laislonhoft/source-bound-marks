# Ataques de oportunidade

Disponível a partir da **0.7.0**, como opção desativada por padrão. Ao detectar um inimigo saindo do alcance de uma arma corpo a corpo, o módulo interrompe o movimento dentro do alcance e oferece o ataque ao jogador responsável. Aceitar abre a atividade da arma pelo Midi-QOL, com o inimigo como alvo. Não exige macro na ficha.

## Ativar e usar

1. Atualize o módulo e recarregue o mundo para todos os participantes.
2. Em **Configurar ajustes → Marcas Vinculadas**, ative **Oferecer ataques de oportunidade**.
3. Inicie o combate, inclua os atacantes na iniciativa e mantenha o mestre ativo na mesma cena. O jogador que receberá a oferta também deve estar nessa cena.
4. Use disposições **Amigável** e **Hostil** nos tokens. Neutros não provocam ofertas automáticas. A arma deve estar equipada e possuir atividade de ataque corpo a corpo.
5. Arraste o inimigo para fora do alcance. O jogador escolhe a arma e clica **Atacar** ou **Não atacar**. Sem proprietário jogador conectado, a oferta vai para o mestre. A janela fecha após 45 segundos sem resposta, como recusa.
6. Ao aceitar, resolva o ataque pelo Midi-QOL. **O movimento fica interrompido; depois do ataque, continue o deslocamento manualmente**, se a criatura ainda puder se mover. Mesmo um ataque cancelado após aceitar deixa o token parado para conferência.

Se todos recusarem, o módulo conclui o caminho solicitado. Caminhos com pontos intermediários são preservados. O movimento é executado pelo usuário que o iniciou, com as opções de restrição do movimento original; o módulo não usa permissões do mestre para atravessar paredes com o token de um jogador.

O ataque segue as configurações de rolagem, acerto e dano do Midi-QOL. Se sua mesa usa botões no chat, conclua o ataque por eles. O token permanece dentro do alcance enquanto o ataque é resolvido, permitindo as verificações normais das marcas, da emanação de Elementais Menores e de Colossus Slayer. O módulo não adiciona um segundo ataque nem copia o dano por fora do workflow.

## Reações e alcance

- A oferta exige reação disponível no Midi-QOL e ausência das condições incapacitantes verificadas por ele. O módulo também registra a própria reação no ator quando ocorre a rolagem de ataque, mesmo em erro, e bloqueia novos AdOs até o início do próximo turno desse ator. Recarregar não apaga um uso concluído.
- Reservas durante uma oferta impedem duas ofertas simultâneas para o mesmo ator. Se a resposta do ataque ficar incerta por desconexão ou timeout, a reserva permanece até o próximo turno do ator no cliente do mestre. Confira o chat antes de resolver manualmente. Recarregar o mestre perde reservas pendentes, mas preserva usos já registrados.
- Recusar a oferta não gasta reação. Se o uso da arma já começou, o Midi pode consumir a reação na ativação conforme sua configuração; o módulo não desfaz esse consumo automaticamente ao cancelar a rolagem.
- A reação se renova no início do turno do atacante, não em todo turno do combate. O limite de Colossus Slayer continua separado: uma vez por turno, inclusive no turno de outra criatura.
- A distância usa a medição do Midi, o tamanho dos tokens e sua opção de elevação. O caminho é amostrado em intervalos de até um quarto de espaço de grade; a parada ocorre na última amostra dentro do alcance. Pode resultar em posição fora do encaixe da grade. Percursos extremamente longos devem ser divididos.
- O alcance vem de `system.range.reach` da arma; na ausência dele, 5 pés/1,5 m. Pés e metros são suportados. Armas de 5 e 10 pés geram ofertas ao sair de seus respectivos alcances. Alcances especiais fornecidos apenas por macros ou fórmulas de outros módulos não são inferidos.
- Antes de abrir o ataque, o módulo confere novamente posição, turno, alcance, paredes e percepção pelo Midi. Mudanças interrompem o fluxo para resolução manual.
- Great Weapon Master 2024 não acrescenta proficiência a esses AdOs, inclusive quando ocorrem no próprio turno. Outros bônus elegíveis continuam pelo fluxo normal.

## Desengajar, teleporte e movimento forçado

O deslocamento comum pode provocar AdO; teleportes e movimentos sem uso do movimento, ação, ação bônus ou reação da criatura têm exceções nas [regras básicas de 2024](https://www.dndbeyond.com/sources/dnd/br-2024/playing-the-game).

O módulo reconhece os status/identificadores técnicos `disengage` e `disengaged`, além de efeitos ativos com `flags.source-bound-marks.noOpportunity = true`. O nome visual traduzido de um efeito, sozinho, não é suficiente. Para Desengajar sem um desses efeitos, empurrões, reposicionamentos e exceções de características:

**Selecione o token e pressione Shift+O antes de movê-lo.** Isso ignora o próximo movimento manual desse token nesse cliente. Pressionar novamente cancela a exceção. O atalho pode ser alterado em **Configurar controles**. Se outro participante mover o token, ele deve ativar o atalho no próprio cliente.

Movimentos pela API, configuração da ficha/token, colagem e desfazer não geram ofertas. Ações de caminho identificadas como teleporte/movimento forçado e mudanças de nível também são ignoradas. **Um empurrão feito como arrasto comum não pode ser distinguido automaticamente de movimento voluntário:** use o atalho ou recuse a oferta.

## Limites e teste na mesa

Esta versão cobre o AdO comum com armas corpo a corpo, incluindo armas naturais ou ataque desarmado quando cadastrados como itens de arma com atividade corpo a corpo. Não implementa War Caster, gatilhos de entrada no alcance, Sentinel, Polearm Master, Flyby, múltiplas reações especiais, alcance por macro, montarias ou transporte conjunto. Essas exceções precisam ser resolvidas pela mesa. Não use duas automações de AdO ao mesmo tempo.

A escolha usa os dados da arma, independentemente do nome traduzido. A interface da oferta continua em português. A cobertura de dez idiomas anunciada na página principal refere-se aos nomes de magias.

**Validação:** testes simulados de movimento, sockets, permissões, reações, arma escolhida, cancelamento e integração com GWM. Ainda não validado em uma sessão real do Foundry. Primeiro teste com um personagem e um inimigo: aproximar não deve oferecer; sair deve oferecer; recusar deve continuar; aceitar deve abrir a arma e parar; repetir antes do próximo turno não deve oferecer; Shift+O deve ignorar um movimento.

O controle usa o [hook preMoveToken do Foundry 14](https://foundryvtt.com/api/v14/functions/hookEvents.preMoveToken.html), rejeitando sincronamente o movimento original e executando os segmentos depois das verificações. Não há alteração de PV direta por esta funcionalidade. Sem mestre conectado, há aviso para resolução manual; com o mestre em outra cena ou erro de comunicação, o movimento interceptado permanece parado.
