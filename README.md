# Un personatge i una pilota 3D

Una demo web 3D mínima: un personatge que es mou, una pilota amb física avançada i dues porteries amb xarxa, pals i detecció de gol. La pilota inclou passos fixos, gravetat, arrastre d'aire, fricció, rodadura, Giro i efecte Magnus.

## Com jugar

- **WASD** o les **fletxes**: mou el personatge.
- **Espai**, el botó **Pateja la pilota** o un clic al camp: pateja la pilota quan ets a prop.
- **R**: reinicia.
- En mòbil, utilitza els controls tàctils.

Three.js està inclòs localment a `vendor/`, així que la demo no depèn d’un CDN. Per carregar els mòduls ES correctament, sirveix la carpeta amb `python3 -m http.server 3000` i obre `http://localhost:3000`.

## Rendiment en PCs lentas

La qualitat s’adapta automàticament si detecta fotogramas lents. El selector **Qualitat** també permet triar **Fluid**, **Equilibrada** o **Alta**. El mode Fluid redueix la resolució, desactiva les ombres i utilitza geometría i materials més lleugers.
