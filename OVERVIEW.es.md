**Idiomas:** English, 한국어, 简体中文 y Español. El plugin usa el idioma de la app, o puedes elegir uno en sus ajustes.

Paseo muestra todos los proyectos en una sola columna larga. Cuando tienes una docena o más, encontrar uno obliga a desplazarse. Con este plugin puedes agrupar los proyectos, por ejemplo en Trabajo, Clientes o Proyectos personales, y contraer los grupos que no estás usando. Cuando un agente reparte el trabajo entre subagentes en otros espacios de trabajo, unas líneas muestran cuáles van juntos.

## Actívalo después de instalarlo

Instalar el plugin no cambia la barra lateral. Paseo solo cambia de vista cuando la eliges tú.

1. Abre **Ajustes → Barra lateral**.
2. En **Vista**, elige **Grupos de proyectos**.

La segunda captura muestra los dos pasos. Para volver, elige **Vista predeterminada**. Tus grupos se conservan.

## Crear grupos

Haz clic en **Nuevo grupo**, arriba en la barra lateral, y escribe un nombre. Luego arrastra proyectos al grupo.

- Suelta un proyecto sobre el encabezado de un grupo para agregarlo al final de ese grupo.
- Suéltalo entre dos proyectos para colocarlo donde aparece la línea azul.
- Arrastra el encabezado de un grupo para mover el grupo completo.
- En un teléfono o una tableta, mantén presionado el nombre de un proyecto o grupo y luego arrástralo. Un deslizamiento rápido desplaza la lista.
- Los proyectos que todavía no ordenaste quedan en **Sin grupo**. Los proyectos nuevos también llegan ahí.
- Eliminar un grupo no toca sus proyectos. Vuelven a **Sin grupo**.

El botón de contraer de la barra de herramientas contrae a la vez todos los grupos, las secciones Sin grupo, los proyectos y los subproyectos. Cuando todo está contraído, el mismo botón vuelve a expandirlo todo.

Contraer un proyecto o un grupo oculta sus espacios de trabajo, pero no su estado. La fila contraída muestra en su ícono el estado más urgente: requiere respuesta, falló, en curso o listo para revisar. Sin grupo hace lo mismo. Si el espacio de trabajo que tienes abierto está dentro, la fila contraída también se rellena con un color suave, para que veas dónde quedó.

Los espacios de trabajo fijados aparecen en la sección **Fijados**, arriba, con el nombre de su proyecto en la línea debajo del título. Si todos los espacios de trabajo de un proyecto están fijados, el proyecto muestra un pin en lugar de la flecha de contraer.

El botón ⋯ de un proyecto lo mueve a otro grupo, lo anida en otro proyecto, crea un espacio de trabajo nuevo, abre sus ajustes del proyecto, lo renombra, copia su ruta o lo quita de Paseo. El botón ⋯ de un espacio de trabajo lo renombra, cambia sus etiquetas, lo marca como leído o no leído, lo fija, copia la ruta o la rama, o lo archiva. Los ajustes del proyecto se abren en la app de escritorio y en el navegador. La app del teléfono no tiene esa opción, porque el plugin no puede abrir esa página ahí.

## Subproyectos

Un proyecto puede quedar dentro de otro, por ejemplo una carpeta de plugins dentro del proyecto que los contiene. Abre el menú ⋯ del proyecto y elige el proyecto padre en **Anidar en un proyecto**. La lista muestra los demás proyectos del mismo grupo, o de Sin grupo.

- Un subproyecto aparece debajo de su padre, un nivel más adentro, después de los espacios de trabajo del padre.
- Contraer el padre oculta sus subproyectos, y el ícono contraído incluye también su estado.
- Solo hay un nivel: un proyecto que tiene subproyectos no puede anidarse en otro.
- Para sacarlo, elige **Volver al nivel principal** en el mismo menú. Queda justo después de su padre. También sirve moverlo a un grupo o arrastrarlo a uno.
- Si se quita el proyecto padre, sus subproyectos ocupan su lugar en el grupo.

## Varios hosts

Cuando la app está conectada a más de un host, esta vista muestra los proyectos de todos ellos.

- Sin grupo se divide en una sección por host, por ejemplo "Sin grupo · Mac". Un proyecto nuevo llega a la sección de su propio host.
- Los proyectos dentro de los grupos llevan una pequeña etiqueta con el nombre del host después de su nombre, para distinguir dos proyectos con el mismo nombre. Puedes desactivarlas con **Etiquetas con el nombre del host** en los ajustes.
- Un grupo puede tener proyectos de distintos hosts. El host de un proyecto nunca cambia, así que si lo sueltas en la sección Sin grupo de otro host, vuelve a la suya.
- Las etiquetas usan los nombres de host de los ajustes de Paseo. Si dos hosts se ven iguales, cambia el nombre de uno en **Ajustes → Host → Resumen**.
- Los grupos se guardan en el host que ofrece esta vista. Mientras otro host está desconectado, sus proyectos se ocultan, y vuelven al mismo lugar cuando se reconecta.

## Relaciones entre agentes

Un agente puede iniciar subagentes en otros espacios de trabajo, incluso en otros proyectos. Los grupos pueden dejarlos lejos entre sí, así que la barra lateral los une.

- Una línea a la izquierda une el espacio de trabajo del agente padre con los espacios de trabajo de sus hijos.
- La fila del padre muestra cuántos hijos tiene.
- Cada familia tiene su propio color, compartido por su línea y por el número de hijos, para que las familias que se cruzan se distingan bien.
- Si seleccionas uno de ellos o pasas el puntero encima, toda la familia se resalta.
- Ambas vistas muestran solo los subagentes en ejecución dentro del mismo espacio. Cuando termina el último, desaparecen el número y la flecha. Pulsa una fila para abrir su pestaña. La flecha junto al número contrae o expande la lista en este dispositivo.
- En el host del complemento también aparecen los subagentes internos de proveedores como Codex. Al elegir uno se abre su vista o se enfoca su pestaña si ya está abierta. Los clientes antiguos sin controles de pestañas abren la conversación principal.
- En **Líneas**, elige el grosor de 1, 2 o 3 píxeles y el color para ambas vistas. El valor inicial es de 2 píxeles con colores automáticos. Desactiva **Líneas entre espacios** para ocultar esas líneas, el recuento y el resaltado sin ocultar las ramas internas.

**Por relación**, arriba en la barra lateral, muestra el árbol de agentes: cada padre con sus hijos debajo, y el nombre del proyecto debajo de cada agente. Sigue las mismas opciones de vista que la vista por proyecto: el orden, el título, los indicadores de estado, y la rama y las etiquetas debajo de cada nombre. **Por proyecto** vuelve a los grupos. La barra lateral siempre se abre en **Por proyecto**.

En la app de escritorio y en el navegador puedes recorrer la lista con el teclado. Cuando una fila de la barra lateral tiene el foco:

- ↑ y ↓ pasan de una fila a otra.
- ← contrae una fila y → la expande.
- P salta al agente padre.
- [ y ] saltan al hermano anterior y al siguiente. Desde un padre, ] salta a su primer hijo y [ al último.

Un salto expande el grupo o el proyecto que oculta el destino y se desplaza hasta él.

## Colores e íconos

Los proyectos muestran la imagen que les diste en Paseo, o una carpeta si no tienen ninguna.

Para cambiar el aspecto, haz clic en el botón de paleta de un grupo o de un proyecto, o en el ícono de un proyecto. Elige uno de 11 colores y uno de 70 íconos, con los de desarrollo primero, busca cualquier ícono de Lucide por su nombre o escribe un solo emoji. Para un espacio de trabajo, usa **Cambiar color** en su menú ⋯. El color se aplica al nombre y al ícono.

Lo que elijas aquí solo se ve en esta vista y no cambia nada en Paseo. Restablece el ícono para recuperar la imagen propia del proyecto. Las imágenes pueden ser PNG, JPEG, GIF o WebP, o un SVG que no cargue archivos externos.

## Ajustes

El botón del extremo derecho de la barra de herramientas abre un menú **Vista** como el de la barra lateral de Paseo: cómo se ordenan y se titulan los espacios de trabajo, qué se muestra debajo y al lado de sus nombres, y si se muestran los espacios en segundo plano. **Ajustes…**, al final de ese menú, abre los ajustes del plugin, donde puedes cambiar:

- el tamaño del texto, de 11 a 15 pt
- la altura de las filas
- el espacio entre grupos, de ninguno a muy grande
- cuánto se desplazan a la derecha los proyectos y los espacios de trabajo
- si los nombres de grupo van en negrita
- qué detalles se muestran: íconos de proyecto, etiquetas con el nombre del host, indicadores de estado, estado en filas contraídas, la sección Fijados y las líneas de relación
- el indicador de actividad: un círculo giratorio, un gato o un perro corriendo, un conejo saltando, o un cohete despegando. En Actividad puedes elegir un color o usar el del tema
- cómo se muestran los espacios de trabajo: ordenados por nombre, creación o último mensaje; titulados con su título o con el nombre de la rama; una línea con la rama y las etiquetas debajo del nombre; líneas modificadas, última actividad o nada a la derecha del nombre; y si se muestran los espacios en segundo plano
- el idioma: igual que la app, English, 한국어, 简体中文 o Español

Los ajustes se guardan en cada dispositivo, así que el teléfono y la computadora pueden verse distintos.

## Qué guarda

Los grupos, su orden, los colores y los íconos se guardan en los ajustes del plugin en el daemon. Todas las apps conectadas a ese daemon ven los mismos grupos. Qué grupos están contraídos se guarda en cada dispositivo. Las imágenes de los proyectos vienen del daemon que ejecuta el plugin, por una conexión local que usa los módulos instalados de Paseo. Nada se envía a un servicio externo. Si una imagen no se puede leer, se muestra el ícono de carpeta. Los colores de las etiquetas y marcar un espacio de trabajo como leído o no leído usan la misma conexión local, porque la API de plugins no ofrece ninguna de las dos cosas. Un daemon solo responde por su propio host, así que en otro host las etiquetas se muestran sin colores. Las relaciones entre agentes vienen de la propia lista de agentes de Paseo, así que el plugin no guarda nada para ellas.

Quitar un proyecto le pide al daemon que ejecuta el plugin que lo quite, por la misma conexión local, porque la API de plugins no tiene una llamada para eso. Solo se pueden quitar así los proyectos de ese mismo daemon. Paseo archiva los espacios de trabajo del proyecto y deja la carpeta del proyecto en el disco. Los worktrees que Paseo creó para esos espacios de trabajo pueden borrarse al archivarlos. El cuadro de confirmación te lo avisa antes de hacer nada.

Renombrar un proyecto funciona igual, porque la API de plugins tampoco tiene una llamada para eso. El nombre nuevo se ve en todo Paseo. Solo se pueden renombrar aquí los proyectos del daemon que ejecuta el plugin; para los demás, el menú lo indica. Si guardas un nombre vacío, vuelve el nombre que elige Paseo.

Cuando el proyecto padre de un subproyecto desaparece de la lista, el plugin le pregunta al daemon, por la misma conexión local, si el padre todavía existe. Solo limpia el enlace cuando el daemon confirma que el padre ya no está, así una lista que todavía se está cargando nunca pierde tus subproyectos.

## Límites

- No desinstales el plugin para actualizarlo. Desinstalarlo borra tus grupos, colores e íconos. Actualízalo desde la página de Plugins o con `paseo plugin update project-groups`.
- Los espacios de trabajo no se pueden arrastrar, porque cada uno pertenece a la carpeta de su proyecto.
- El daemon y la app necesitan Paseo 0.16 o posterior. Las apps más antiguas muestran el plugin como incompatible y mantienen la barra lateral predeterminada.
