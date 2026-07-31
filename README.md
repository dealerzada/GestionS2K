# S2K Dashboard — Admin + Usuarios + Bitácoras

## Requisitos
- Node.js 20+
- npm

## Instalar
```bash
npm install
```

## Ejecutar
```bash
npm start
```

Abre:
http://localhost:3000

## Cuenta inicial
- Usuario: admin
- Contraseña: s2k2026

Cámbiala antes de usarlo en producción.

## Estructura
- `server.js` — API, autenticación, permisos y base de datos.
- `s2k.db` — SQLite, se crea automáticamente al iniciar.
- `public/index.html` — frontend actual.
- `public/styles.css` — estilos.
- `public/script.js` — frontend actual.

## Roles incluidos
- Usuario: puede gestionar sus propias bitácoras.
- Moderador: puede gestionar bitácoras y consultar todas.
- Administrador: usuarios + bitácoras + todas las bitácoras.
- Fundador: mismo nivel de permisos base, preparado para ampliar.

## Nota de seguridad
El JWT usa una clave de entorno. En producción define:
`JWT_SECRET=una_clave_larga_y_aleatoria`

El login ya no depende de `localStorage` para las credenciales: las contraseñas se almacenan como hashes bcrypt en SQLite.

La interfaz existente necesita conectar sus formularios/menús a `/api/auth/login`, `/api/users`, `/api/logs`, `/api/roles` y `/api/search`.
