# Neon Football VR

Una demo web 3D immersiva amb dos personatges animats: tu amb l'equip **7** i el company **Nico · 10**, que es mou i pateja la pilota automàticament. Hi ha dues porteries amb xarxa, pals, travesos i detecció de gol, a més d'una celebració amb confeti.

La pilota inclou passos fixos, gravetat, arrastre d'aire, fricció, rodadura, gir i efecte Magnus. Els personatges tenen animacions de carrera, repòs i patada, colors d'equip, dorsal i indicador sobre el cap.

## Com jugar

- **WASD** o les **fletxes**: mou el teu personatge.
- **Espai**, el botó **Pateja la pilota** o un clic al camp: pateja la pilota quan ets a prop.
- **R**: reinicia.
- En mòbil, utilitza els controls tàctils.
- **Vista VR / Càmera TV**: canvia entre la vista en primera persona i la càmera general. En VR, arrossega el ratolí o la pantalla per mirar; **Q / E** també giren la vista.
- En un navegador i visor compatibles amb WebXR, **Entra en VR** obre la sessió immersiva. Els sticks dels mandos mouen i giren; el botó de selecció pateja.

Nico juga com a company: busca la pilota quan tu no tens el control i envia-la cap a la porteria contraria. La vista VR de l'escriptori no necessita un visor; WebXR només està disponible si el navegador i el maquinari ho permeten.

Three.js està inclòs localment a `vendor/`, així que la demo no depèn d'un CDN. Per carregar els mòduls ES correctament, serveix la carpeta amb `python3 -m http.server 3000` i obre `http://localhost:3000`.

## Rendiment en PCs lentas

La qualitat s'adapta automàticament si detecta fotogramas lents. El selector **Qualitat** també permet triar **Fluid**, **Equilibrada** o **Alta**. El mode Fluid redueix la resolució, desactiva les ombres i oculta els detalls decoratius de l'estadi per mantenir una experiència fluida.
