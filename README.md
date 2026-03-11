# 🦠 VIRUS! — Juego de Cartas Multijugador

## Cómo subir a Replit

1. Ve a [replit.com](https://replit.com) e inicia sesión (o crea cuenta gratis)
2. Haz clic en **"+ Create Repl"**
3. Elige la plantilla **"Node.js"**
4. En la pestaña de archivos, sube o copia estos archivos:
   - `server.js` → en la raíz
   - `package.json` → en la raíz
   - `.replit` → en la raíz
   - `public/index.html` → crea la carpeta `public` y pon el archivo ahí
5. En la consola de Replit, escribe: `npm install`
6. Presiona el botón **"Run"** ▶️
7. Replit te dará una URL pública — ¡compártela con tus amigos!

## Cómo jugar

- El **anfitrión** entra a la URL y crea una sala
- Los **demás jugadores** entran a la misma URL y usan el código de sala (o el link directo)
- El anfitrión inicia la partida cuando todos estén listos (mínimo 2 jugadores)

## Reglas rápidas

🎯 **Objetivo**: Tener 4 órganos sanos (corazón, cerebro, hueso, estómago)

| Carta | Efecto |
|-------|--------|
| 🫀 Órgano | Agrega un órgano a tu cuerpo |
| 🦠 Virus | Infecta/destruye un órgano del rival |
| 💊 Medicina | Cura virus o vacuna/inmuniza tus órganos |
| 🫴 Ladrón | Roba un órgano sano de un rival |
| 🔬 Error de Lab | Todos intercambian manos en sentido horario |
| 🧤 Guante de Látex | Bloquea cartas de acción hasta tu próximo turno |
| 🔄 Transplante | Intercambia un órgano tuyo con el de un rival |

## Stack técnico
- **Backend**: Node.js + Express + Socket.io
- **Frontend**: HTML/CSS/JS puro (sin frameworks)
- **Comunicación**: WebSockets en tiempo real
