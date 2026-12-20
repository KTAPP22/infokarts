# KART-ANALYTICS
Clasificación de karts 4T por rendimiento observado. Proyecto independiente, inspirado en la funcionalidad de KTAPP22/DATOS; no modifica su repositorio. Implementación original Python + interfaz web sin dependencias frontend.

## Arranque
Python 3.12:
```sh
python -m venv .venv
# Activar entorno virtual: Windows .venv\\Scripts\\activate; Linux/macOS source .venv/bin/activate
pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 8000
```
Abrir http://localhost:8000. En la misma red, abrir IP del servidor:8000. Para acceso remoto, usar HTTPS y autenticación mediante proxy inverso. No exponer directamente a Internet: los controles de simulador y datos son accesibles a usuarios de la red; no se incluyen cuentas.

## Servidor permanente
En un servidor Linux propio o una VM que esté siempre activa (gratuita si dispone de ella, sin garantía de disponibilidad): instalar Docker y ejecutar `docker compose up -d --build`. El proceso inicia los cuatro recopiladores, reconecta con espera creciente y guarda SQLite en volumen persistente. El navegador no tiene que estar abierto. Backup periódico: usar SQLite .backup. No usar múltiples workers ni réplicas con este backend SQLite. El alojamiento no está provisionado. GitHub almacena código; no ejecuta un WebSocket continuo 24/7. Supabase no es necesario en esta primera versión; una futura migración permite múltiples servidores.
 
## Fuentes y límites
- Configuraciones HTTP consultadas: Lucas Guerrero (9953), Campillos (9373), Vendrell (10763), Zuera (6943). El 20-12-2026 se realizaron cuatro handshakes WSS con éxito; Lucas y Zuera enviaron init, sin vueltas. Campillos y Vendrell no enviaron tramas durante la breve prueba.
- Decoder lee cabeceras dinámicas no/dr/llp/blp/tlp de la tabla y los cambios de celdas. Requiere verificar el formato durante una tanda activa antes de considerar producción. El dorsal debe corresponder al número físico; en resistencias puede representar el equipo y entonces no es válido para ranking de chasis.
- No reconstruye vueltas que ocurrieron sin conexión: solo última vuelta observada si aumenta el contador. Primera observación se usa de referencia. Al disminuir contador se inicia nueva secuencia. Si se pierde un reinicio de sesión entre desconexiones, puede perderse alguna vuelta: se requiere ID oficial de sesión para resolverlo de forma definitiva. Los deltas necesitan contador y tiempo explícitos, por prudencia.
- Registro real y simulación en fuentes separadas, no se fusionan. Simulador genera 24 karts cada dos segundos, con persistencia por sesiones; iniciar solo en vista ficticia. 
- Puntuación sobre 100: 40% Top 5, 30% mejor vuelta, 20% media válida, 10% desviación estándar. Se utiliza banda de 2% del mejor Top 5; a partir de cinco vueltas y dos karts comparables. Vuelta atípica: >8% de mediana del grupo piloto/secuencia cuando se dispone de cinco datos. Datos originales conservados. Comparar únicamente condiciones similares; no es una medición de potencia ni de agarre.
- Nivel de confianza inicial según volumen y variedad de pilotos; no es garantía estadística. Ranking agrega tiempos dentro del período seleccionado, no corrige todavía peso, clima o habilidad individual. No confundir condiciones de seco/mojado.
- Permisos de uso de los datos deben confirmarse con el proveedor/circuito antes de desplegar indefinidamente.
- Historial y exportación JSON; monitor muestra conexión y últimas tramas. Datos reales nunca se reemplazan por valores ficticios.
- La interfaz es responsive y tiene manifest básico; instalación PWA completa y sincronización remota requieren HTTPS e iconos/service worker en una versión posterior.
## Pruebas
`python -m unittest discover -s tests -v`

## Despliegue en Railway (plan Free)
1. Conectar GitHub y seleccionar `KTAPP22/infokarts`, rama `main`, usando el Dockerfile existente.
2. **Antes de publicar**, agregar un volumen persistente montado en `/data` y estas variables:
   - `KART_DB=/data/kart.db`
   - `PORT=8000`
   - `KART_USERNAME=kart`
   - `KART_PASSWORD`: contraseña propia de al menos 16 caracteres, guardada solo como variable de Railway.
   - `RAILWAY_RUN_UID=0` (Railway monta el volumen como root; necesario para escritura en este contenedor).
   - `COLLECTOR_ENABLED=1` solo tras confirmar autorización de uso del timing.
3. En Settings, configurar una réplica, healthcheck `/health`, y política On Failure. Generar dominio HTTPS apuntando al puerto 8000. Acceder con usuario y contraseña; no compartirlos públicamente.
4. Verificar `/health` y el monitor de circuitos. Reiniciar y comprobar que el historial sigue disponible. El programa comprueba que existe el volumen montado y que se ha configurado contraseña al arrancar en Railway.
5. Supervisar uso y almacenamiento: Free dispone de créditos mensuales y puede suspender servicios cuando se agoten. El servicio puede dormir si no hay tráfico saliente. No es una garantía de ejecución continua. No activar un plan de pago sin autorización.
6. No existe aún alojamiento activo. El dominio lo asignará Railway tras el despliegue. Los datos demo permanecen separados.
