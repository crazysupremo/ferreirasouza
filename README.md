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

## Funções inteligentes
São regras em `public/taller.js`: não usam IA nem serviços pagos.
- `PISTAS`: palavras (espanhol e português) que ligam a queixa do cliente a um serviço. Acrescenta aqui as que faltarem.
- `URGENCIAS`: frases que mostram um aviso de segurança ao cliente e marcam a visita como urgente no painel. Revê estes textos.
- `INICIOS`: datas das letras das matrículas, para estimar o ano do carro. É aproximado; acrescenta uma linha quando sair uma letra nova.
- No painel, **Para mirar ahora** junta urgências, atrasos, carros por levantar e lembretes do próximo dia aberto.

## Utilizador e senha do admin
O admin escolhe os seus em **Ajustes > Tu usuario y tu clave**. Com o Turso fica guardada para sempre; sem ele, perde-se ao reiniciar. A senha do servidor (`ADMIN_PASSWORD`, ou a dos Logs) continua a funcionar com qualquer utilizador, para recuperar o acesso.

## App do admin no Android
Abre `/admin` no Chrome do telemóvel e toca em **Instalar la app**. Atualiza-se sozinha com o site. Precisa de internet.

## Chat
O cliente escreve em **Chat** no site; tu respondes em **Mensajes** no admin. Morada, horário e telefone são respondidos automaticamente com o que está em Ajustes. As palavras reconhecidas estão em `PREGUNTAS`, em `public/taller.js`.

## Registo de erros
No admin, **Registro de errores** mostra o que falhou (servidor, base de dados, ecrã do cliente e marcações recusadas) e uma verificação do que pode impedir marcações. Não guarda dados de clientes.

## Código compactado
O site no Render usa a pasta `dist`: o mesmo código, sem comentários e com nomes encurtados. Depois de mudar algo em `public`, corre `npm install` e `npm run build` antes de enviar. Se te esqueceres, o site usa `public` e funciona na mesma.
Isto dificulta a leitura, mas nenhum site consegue esconder por completo o código que corre no navegador. As senhas, as marcações e a base de dados ficam só no servidor.

## Publicar no Render
- Build: `npm install`. Start: `npm start`.
- `ADMIN_PASSWORD`: senha do admin.
- `TALLER_WHATSAPP` (opcional): número com prefixo. Fica guardado no Render mesmo sem base de dados.
- `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN`: base de dados. Sem estas duas, as marcações ficam na pasta `data` e perdem-se quando o Render reinicia.
- Preenche o responsável e o email em Ajustes e manda rever o texto de privacidade.
