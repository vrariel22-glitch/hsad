# Aetherfall Forged MMORPG Online

Juego web 2D online estilo MMORPG/arena, hecho para abrir en Chrome, subir a GitHub y desplegar en Render.

## Probar local

```bash
npm install
npm start
```

Abrir:

```text
http://localhost:3000
```

## Subir a GitHub + Render

1. Descomprimí el ZIP.
2. Subí la carpeta a un repositorio de GitHub.
3. En Render creá un **New Web Service** conectado al repo.
4. Build Command: `npm install`
5. Start Command: `npm start`
6. El proyecto ya trae `render.yaml` y usa `PORT` automático.

## Persistencia

Por defecto guarda usuarios/ranking en JSON dentro de `DATA_DIR`. En Render se recomienda usar Persistent Disk montado en `/var/data`, ya configurado en `render.yaml`.

## Controles

- WASD / Flechas: moverse.
- Mouse: apuntar.
- Click izquierdo / Space: ataque básico.
- Q, E, R, F: habilidades.
- 1: poción.
- M: alternar minimapa.
- Esc: volver al lobby.

## Diseño técnico

- Server liviano: Socket.IO + estado de salas. No carga imágenes pesadas en RAM.
- Cliente fluido: movimiento local, interpolación remota, `requestAnimationFrame`, limitadores gráficos.
- Assets empaquetados: pocos archivos grandes para no subir miles de imágenes.
