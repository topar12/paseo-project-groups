Grupos de proyectos añade una vista a la barra lateral de Paseo para organizar proyectos y seguir a los subagentes en ejecución. Puedes reunir proyectos de distintos hosts en un grupo. Aunque lo contraigas, verás si algún agente necesita una respuesta.

## Seguir una tarea

En **Por proyecto**, el número junto a la flecha de un espacio de trabajo indica cuántos subagentes siguen activos en él. Si un agente de otro espacio de trabajo inicia varios subagentes en uno, los que siguen activos también aparecen ahí. Despliega la lista y selecciona un nombre para abrir su tarea. En una pantalla ancha, un subagente iniciado desde una conversación del mismo espacio de trabajo se abre en el panel lateral, y la conversación del agente principal sigue a la vista. Los subagentes de un proveedor se abren ahí de uno en uno. Para abrir los subagentes como pestañas normales, elige **Pestaña** en **Ajustes → Orden y acciones → Abrir en**. Una conversación que ya tiene una pestaña se abre en ella. Al terminar el último subagente, desaparecen la flecha y el número. Las conversaciones se conservan.

Una **línea de color** une a los agentes que trabajan en espacios distintos. Si una fila contraída oculta un agente, la línea termina en esa fila. El número junto al icono de bifurcación cuenta los hijos en otros espacios. Selecciona una fila o pasa el puntero sobre ella para resaltar las filas relacionadas. Si pasas el puntero sobre una fila contraída, se resaltan todas las filas relacionadas con los agentes que oculta.

Cambia a **Por relación** para ver quién inició cada tarea. Por ejemplo, el agente que prepara la pantalla de pago puede encargar la revisión del diseño móvil y las pruebas de pago a dos subagentes. Ambos aparecen debajo del agente que los inició, incluso si trabajan en proyectos distintos. Vuelve a **Por proyecto** para ver los grupos.

Cambia a **Por estado** para ver primero lo que te necesita. Cada espacio de trabajo aparece bajo su propio estado, con el nombre de su proyecto. Un proyecto con espacios en varios estados aparece en cada uno. Primero va el proyecto con el cambio más reciente. Cuando cambia un estado, solo se mueve ese espacio, y en el escritorio y la web se ve cómo se desliza a su nueva sección. Aquí no se pueden arrastrar proyectos. La barra lateral se abre en la última vista que usaste en ese dispositivo.

En **Por proyecto** y **Por estado**, cada proyecto muestra al principio todos sus espacios de trabajo. En **Ajustes → Orden y acciones → Espacios visibles por proyecto** puedes elegir una cantidad fija, **Automático** o **Mostrar todos**. Si eliges **Automático**, muestra los siete primeros espacios, los que siguen pendientes y el que tienes abierto. La cantidad fija incluye el espacio abierto. **Mostrar más** despliega la lista completa de ese proyecto y **Mostrar menos** vuelve a la lista corta. En **Por estado** se aplica a la lista del proyecto en cada sección.

Si no usas **Por relación** o **Por estado**, puedes ocultarlas en ese dispositivo desde **Opciones de vista → Mostrar**. **Por proyecto** siempre está, porque ahí se editan los grupos.

## Activar la vista

Tanto la aplicación como el servicio de Paseo necesitan la versión 0.16 o posterior. Activa los plugins en el host. No necesitas cuentas, credenciales ni herramientas adicionales.

1. Abre **Ajustes → Barra lateral**.
2. En **Vista**, elige **Grupos de proyectos**.
3. Pulsa el botón de carpeta (**Nuevo grupo**) en la parte superior de la barra lateral, escribe un nombre y arrastra un proyecto al grupo.

La segunda captura muestra dónde elegir la vista. Si vuelves a la vista predeterminada, se conservan los grupos.

## Organizar proyectos

- Suelta un proyecto sobre el encabezado para añadirlo al final del grupo. Para colocarlo entre dos proyectos, suéltalo en la línea de inserción. Arrastra el encabezado para mover todo el grupo. En pantallas táctiles, mantén pulsado el nombre antes de arrastrarlo. Para cancelar, suéltalo fuera de la lista o pulsa Escape.
- Los proyectos nuevos aparecen en **Sin grupo**. Al borrar un grupo, sus proyectos vuelven allí.
- Arrastra un espacio de trabajo hacia arriba o hacia abajo para cambiar su orden dentro del proyecto. No puede pasar a otro proyecto. Al arrastrarlo, el orden cambia a **Manual**. Los de **Fijados** siguen el orden en que los fijaste.
- En **Por proyecto**, los espacios de trabajo sin proyecto (Paseo 0.22 o posterior) aparecen en **Sin proyecto**, después de **Sin grupo**. La lista muestra por defecto la misma cantidad que un proyecto y solo aparece si hay espacios. En **Por estado**, cada espacio aparece bajo su propio estado.
- En **⋯ → Anidar en un proyecto**, elige un proyecto del mismo grupo. Se admite un nivel de anidación. Elige **Volver al nivel principal** para sacarlo. Si quitas el proyecto padre, los subproyectos ocupan su lugar.
- Fija un espacio de trabajo para verlo arriba. El menú **⋯** también permite cambiar el nombre o las etiquetas, marcarlo como leído o no leído, copiar la ruta o la rama y archivarlo.
- En escritorio y web, al pasar el puntero por un espacio de trabajo aparece un botón Archivar junto a **⋯**. En **Por relación**, el mismo botón en la fila de un agente archiva solo ese agente. Un worktree o algo que sigue en ejecución pide confirmación; lo demás se archiva al momento. En el teléfono se usa el menú **⋯**.
- Selecciona **+** en el encabezado de un grupo, aunque esté contraído, y elige uno de sus proyectos para abrir su pantalla de nuevo espacio de trabajo.
- **Añadir carpeta…**, en la misma lista, empieza en una carpeta que aún no es un proyecto: búscala por su nombre, como en el campo para abrir proyectos de Paseo, o escribe una ruta completa para ver las carpetas que contiene. **›** junto a una carpeta muestra las carpetas que hay dentro. En la aplicación de escritorio, **Examinar** abre la ventana de carpetas del sistema cuando el host de la carpeta es el mismo ordenador. El nuevo proyecto se une al grupo. Si la carpeta ya es un proyecto de otro grupo, el plugin pregunta antes de moverlo. Un nombre solo se busca en tu carpeta personal, como en Paseo; una ruta funciona en cualquier lugar del host. Una carpeta que no existe solo se crea después de confirmarlo. Un grupo vacío abre directamente **Añadir carpeta…**.
- Con varios hosts conectados, **Añadir carpeta…** muestra primero en qué host está la carpeta. Empieza con el host que tiene todos los proyectos del grupo o, si no lo hay, con el que ejecuta el plugin. En cualquier otro host, escribe la ruta completa de una carpeta que ya exista: desde aquí no se pueden buscar sus carpetas. Paseo también crea un espacio de trabajo para esa carpeta y se abre.
- En escritorio y web, **+** y **⋯** aparecen al pasar el puntero por el encabezado de un grupo o proyecto. En el teléfono y en ventanas estrechas están siempre a la vista. El menú **⋯** de un grupo le cambia el nombre, el icono y el color, lo sube o lo baja, o lo elimina.
- **Orden**, en el menú **⋯**, sube o baja un grupo, un proyecto o un espacio de trabajo sin arrastrarlo. En escritorio y web, haz clic derecho en una fila para abrir su menú **⋯**.
- Las filas contraídas muestran el estado más urgente. Primero aparecen las solicitudes de respuesta, luego los fallos, las tareas en curso y los resultados pendientes de revisión. Un fondo sombreado indica dónde está el espacio abierto.
- Al conectar varios hosts, **Sin grupo** se divide por host. Mover un proyecto no cambia su host. Si uno se desconecta, sus proyectos vuelven a la misma posición cuando se conecta de nuevo.

## Personalizar la barra lateral

Usa **⋯ → Cambiar ícono y color** en un grupo o proyecto, o pulsa su icono, para elegir entre 11 colores, buscar iconos de Lucide o escribir un emoji. Para cambiar el color del nombre de un espacio, usa **⋯ → Cambiar color**.

Abre **Opciones de vista → Ajustes…** para ver cómo quedarán los cambios.

- **Qué mostrar** decide lo que aparece en cada fila. Puedes usar el título o el nombre de la rama, y ver a la derecha las líneas modificadas o la última actividad. Los puntos de estado, la rama y las etiquetas se activan por separado. **Solicitudes de extracción** muestra bajo el nombre la solicitud de extracción de GitHub de la rama y el estado de sus comprobaciones. Selecciona el número para abrirla en GitHub. Si desactivas **Líneas entre espacios**, las ramas internas siguen visibles. También puedes mostrar u ocultar los iconos de proyecto, las etiquetas de host, el estado en las filas contraídas y las vistas **Por relación** y **Por estado**.
- **Colores e íconos** permite elegir un color para cada estado y para las líneas. Si no eliges ninguno, los estados siguen el tema y cada familia de agentes tiene su propio color de línea. El trabajo en curso puede mostrar un círculo giratorio, un gato o un perro corriendo, un conejo saltando o un cohete despegando.
- **Tamaño y espacio** ajusta el tamaño del texto, la altura de las filas, la distancia entre grupos y la sangría. El texto también puede tener el mismo tamaño que en la app (Paseo 0.21 o posterior). Los títulos de **Por estado** pueden ser más grandes, y los nombres de grupo ir en negrita. Las líneas miden 1, 2 o 3 píxeles; el valor inicial es 2.
- **Orden y acciones** permite ordenar por nombre, creación, último mensaje o **Manual**. **Manual** mantiene el orden que fijas al arrastrar y pone arriba los espacios de trabajo nuevos. Un espacio que un agente abre en el mismo proyecto va justo debajo de aquel en el que trabaja el agente. Elige cuántos espacios muestra cada proyecto, si los fijados se reúnen arriba y si se ven los espacios en segundo plano. También decides si los subagentes se abren en el panel lateral o en una pestaña.

El plugin sigue el idioma de la aplicación. También puedes elegir español, inglés, coreano o chino simplificado.

## Atajos de teclado

En la aplicación de escritorio y en el navegador, enfoca una fila de la barra lateral. Usa ↑ y ↓ para cambiar de fila, ← para contraer y → para expandir. **P** abre el agente padre. **[** y **]** abren el hermano anterior o el siguiente. Desde un agente raíz, **]** abre el primer hijo y **[** el último.

## Datos y límites

- El host que ofrece la vista guarda los grupos, su orden, la jerarquía, los colores y los iconos. También guarda el orden de los espacios de trabajo que fijas al arrastrar. Cada dispositivo guarda la apariencia y las filas contraídas. Al desinstalar el plugin se borran los grupos y los iconos. Actualízalo sin desinstalarlo para conservarlos. Si tienes que desinstalarlo, guarda antes una copia de `~/.paseo/plugin-settings/project-groups/` en ese host. Después de instalarlo de nuevo, vuelve a copiar los archivos y ejecuta `paseo plugin reload project-groups`.
- El plugin lee información de proyectos, espacios de trabajo y agentes de Paseo. Usa el servicio local de Paseo para las imágenes, los colores de las etiquetas, los nombres de los modelos, el estado de lectura, las acciones de proyecto y los subagentes del proveedor. No contacta con servicios externos ni envía instrucciones o resultados de herramientas a proveedores.
- Con **Solicitudes de extracción** activado, el plugin lee la lista de espacios de trabajo de cada host conectado una vez por minuto. Muestra la solicitud de extracción y las comprobaciones que Paseo ya encontró para cada rama. El plugin no envía peticiones a GitHub ni necesita un token de GitHub. Desactiva la opción para detener estas lecturas.
- También aparecen los subagentes internos de proveedores como Codex. Los de otros hosts conectados requieren Paseo 0.23 o posterior y se leen a través de la conexión de la aplicación. La barra lateral usa sus identificadores, títulos, relaciones, estados y la primera línea de su tarea. Esa línea es el nombre que se muestra, después de una etiqueta con el tipo. Si no hay tarea, se muestra el tipo. Con Paseo 0.19 o posterior, al pulsar un nombre del host del plugin se abre su panel o se enfoca la pestaña existente. En los demás hosts y en clientes anteriores se abre la conversación principal.
- Junto al nombre de cada subagente aparecen su modelo y nivel de razonamiento cuando están disponibles. Si Paseo omite estos datos para un subagente activo de Codex, el plugin consulta únicamente esos dos campos por identificador en la base de datos local de Codex (`~/.codex/state_5.sqlite` por defecto). No lee las conversaciones ni modifica la base de datos, y no puede consultar la de otros hosts.
- Solo puedes cambiar el nombre o quitar proyectos en el host que ejecuta el plugin, y solo allí **Añadir carpeta…** puede buscar o crear carpetas. La API de plugins no ofrece estas acciones, así que usan la conexión local con el daemon. En otro host, **Añadir carpeta…** abre la carpeta con la API de plugins. El nombre nuevo aparece en todo Paseo. Los ajustes del proyecto están disponibles en la aplicación de escritorio y el navegador.
- En **Añadir carpeta…**, un nombre va a la búsqueda de carpetas del daemon, que mira en la carpeta personal. Con una ruta, el plugin lee en su host los nombres de las carpetas que contiene. No lee nombres ni contenido de archivos.
- **Revisa los cambios sin confirmar antes de quitar un proyecto.** Paseo archiva los espacios de trabajo y puede borrar los árboles de trabajo que creó. La carpeta original del proyecto se conserva.

## Código fuente

El código fuente está en [GitHub](https://github.com/topar12/paseo-project-groups). Allí puedes informar de errores y enviar cambios.
