# Cita para o taller

Site de agendamento de reparos de veículos (em espanhol, hora de Espanha).

## Ligar o site
Duplo clique em `iniciar.command`. Abre http://localhost:3000. Para desligar, fecha a janela do terminal.

## Abrir no VS Code
1. `File > Open Folder` e escolhe `cita-taller`.
2. Abre o terminal (`Terminal > New Terminal`), escreve `npm start` e abre http://localhost:3000. Não precisa de `npm install`.

## Mudar os dados da oficina
Edita o bloco `CONFIG` em `public/taller.js`: nome, número de WhatsApp que recebe as marcações, telefone, morada, horário, serviços e feriados locais.

## Painel da oficina
http://localhost:3000/admin. Em **Disponibilidad** e **Ajustes** pausas as marcações, pões um máximo por dia e mudas o WhatsApp, os dados, o horário e os dias fechados. A senha aparece no terminal e muda a cada arranque.
Para uma senha fixa: `ADMIN_PASSWORD=atua-senha npm start`

## Publicar no Render
- Build: `npm install`. Start: `npm start`.
- `ADMIN_PASSWORD`: senha do admin.
- `TALLER_WHATSAPP` (opcional): número com prefixo. Fica guardado no Render mesmo sem base de dados.
- `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN`: base de dados. Sem estas duas, as marcações ficam na pasta `data` e perdem-se quando o Render reinicia.
- Preenche o responsável e o email em Ajustes e manda rever o texto de privacidade.
