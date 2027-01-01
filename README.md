# Cita para o taller

Site de agendamento de reparos de veículos (em espanhol, hora de Espanha).

## Ligar o site
Duplo clique em `iniciar.command`. Abre http://localhost:3000. Para desligar, fecha a janela do terminal.

## Abrir no VS Code
1. `File > Open Folder` e escolhe `cita-taller`.
2. Abre o terminal (`Terminal > New Terminal`), escreve `npm start` e abre http://localhost:3000. Não precisa de `npm install`.

## Mudar os dados da oficina
Edita o bloco `CONFIG` em `public/taller.js`: nome, telefone, morada, horário, serviços e feriados locais.

## Painel da oficina
http://localhost:3000/#taller. A senha aparece no terminal e muda a cada arranque.
Para uma senha fixa: `ADMIN_PASSWORD=atua-senha npm start`

## Publicar
- Define `ADMIN_PASSWORD` no servidor.
- As marcações ficam em `data/citas.json`. Em servidores com disco temporário perdem-se ao reiniciar: usa um disco persistente (`DATA_DIR`) ou troca por uma base de dados.
- Preenche `responsable` e `email` no `CONFIG` e manda rever o texto de privacidade.
