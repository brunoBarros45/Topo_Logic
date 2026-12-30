export type Locale = "es" | "en";

export const TRANSLATIONS = {
  es: {
    appName: "Topo_Logic",
    appTagline: "FEM 3D y Optimización Topológica",
    skipToContent: "Saltar al espacio de trabajo",
    modeSimple: "Modo Simple",
    modeAdvanced: "Modo Avanzado",
    project: "Proyecto",
    newProject: "Nuevo proyecto",
    projectName: "Nombre del proyecto",
    projectDescription: "Descripción",
    create: "Crear",
    cancel: "Cancelar",
    theme: "Tema",
    themeDark: "Oscuro",
    themeLight: "Claro",
    themeSystem: "Sistema",
    language: "Idioma",
    tabModel: "Modelo y Malla",
    tabPhysics: "Cargas y Estudio",
    tabResults: "Resultados",
    viewSetup: "Pre-proceso (R3F)",
    viewResults: "Resultados (VTK.js)",
    viewSetupShort: "Pieza y Cargas",
    viewResultsShort: "Resultados 3D",
    viewSplit: "Comparar Split",
    syncCamera: "Sincronizar cámara",
    uploadTitle: "Subir geometría 3D",
    uploadHint: "Arrastrá o seleccioná archivos .STL, .OBJ, .PLY o .STEP/.STP",
    unitSystem: "Sistema de unidades",
    axisConvention: "Eje vertical",
    autoRepair: "Reparación automática Tier-1",
    uploadAction: "Importar geometría",
    watertight: "Estanca (Watertight)",
    openMesh: "Malla abierta",
    scaleWarningTitle: "Escala sospechosa detectada",
    meshSectionTitle: "Mallado volumétrico",
    elementType: "Elemento",
    elementSize: "Tamaño objetivo",
    generateMesh: "Generar malla",
    meshQuality: "Calidad de malla",
    qualityCoarse: "Baja (Rápida)",
    qualityMedium: "Media",
    qualityFine: "Alta",
    qualityUltra: "Fina",
    showMeshOverlay: "Ver malla 3D",
    materialTitle: "Material isotrópico",
    materialPreset: "Material de catálogo",
    regionsTitle: "Regiones de contorno",
    pickFloodFill: "Selección Flood-Fill",
    creaseAngle: "Ángulo diedro",
    addPlaneRegion: "Región por plano",
    addBoxRegion: "Región por caja",
    supportsTitle: "Apoyos (Dirichlet)",
    loadsTitle: "Casos de carga (Neumann)",
    zonesTitle: "Zonas pasivas (No-Diseño)",
    studyType: "Tipo de estudio",
    studyFem: "FEM Estático Lineal",
    studyTopOpt: "Optimización Topológica 3D (SIMP)",
    optimizer: "Optimizador",
    targetVolume: "Fracción de volumen objetivo",
    stressConstraint: "Restricción de tensión Von Mises (P-norma)",
    maxVonMises: "Tensión límite Von Mises",
    maxIterations: "Iteraciones máximas",
    runStudy: "Ejecutar estudio",
    cancelJob: "Cancelar job",
    scalarField: "Campo FEM",
    fieldVonMises: "Tensión Von Mises",
    fieldDispMag: "Desplazamiento |u|",
    fieldSafetyFactor: "Factor de seguridad",
    colormap: "Paleta de colores",
    deformScale: "Escala deformada",
    animateDeform: "Animar deformada",
    ghostWireframe: "Wireframe indeformado",
    clipPlanes: "Planos de corte",
    densityThreshold: "Umbral isosuperficie ρ",
    probeHint: "Clic sobre la malla para inspeccionar valor nodal (Probe)",
    probeValue: "Valor en punto",
    downloads: "Exportaciones científicas",
    downloadVtu: "Volumen ParaView (.vtu)",
    downloadVtp: "Superficie (.vtp)",
    downloadVti: "Vóxeles TopOpt (.vti)",
    downloadStl: "Geometría reconstruida (.stl)",
    downloadGlb: "Malla 3D (.glb)",
    analyticsDrawer: "Convergencia TopOpt (Recharts)",
    chartCompliance: "Compliance / Energía de deformación",
    chartMassVolume: "Fracción de volumen y Masa restante",
    chartDensityStress: "Cambio Δρ y Tensión máx.",
    massSaved: "Masa ahorrada",
    reduction: "Reducción",
    equilibriumBalanced: "Equilibrio estático verificado",
    // Wizard Simple Mode keys
    wizardStep1: "Pieza",
    wizardStep2: "Caras fijas",
    wizardStep3: "Fuerzas",
    wizardStep4: "Resultados",
    pickFixedBtn: "Seleccionar cara fija (inamovible)",
    pickLoadBtn: "Seleccionar cara para aplicar fuerza",
    pickFixedBanner: "Hacé clic sobre una cara de la pieza para dejarla fija (inamovible) · Esc para cancelar",
    pickLoadBanner: "Hacé clic sobre una cara de la pieza para aplicarle fuerza o torque · Esc para cancelar",
    loadCompression: "Compresión",
    loadTension: "Tracción",
    loadShear: "Corte",
    loadTorque: "Torque",
    flipDirection: "Invertir sentido",
    axisLabel: "Dirección / Eje",
    axisNormal: "Normal a la cara",
    calcFemBtn: "Calcular Resistencia (FEM)",
    calcTopOptBtn: "Optimizar Peso (Topología)",
    safetySafe: "Resiste con margen",
    safetyWarn: "Cerca del límite",
    safetyDanger: "Supera el límite",
    showDeform: "Mostrar deformación",
    deformAuto: "Auto (Visual)",
    deformReal: "Real (1×)",
    exaggerateDeform: "Exagerar deformación (solo visual)",
    exaggerateHint:
      "En piezas rígidas la deformación real es muy pequeña; activá esto solo si querés ver la dirección de flexión.",
    resetPartBtn: "Restablecer pieza original",
    resetShortBtn: "Restablecer",
    validateOptimizedFemBtn: "Validar resistencia (FEM) de pieza optimizada",
    largeDisplacementWarn:
      "Desplazamiento grande (>5% del tamaño de la pieza). El FEM lineal asume pequeñas rotaciones: en torsión fuerte esto genera una expansión radial artificial (√(1+θ²)) y supera el régimen elástico.",
    rotationalWarpLabel: "Corrección rotacional en torsión (sin efecto cono)",
    bandSectionTitle: "Seccionar por Franja (2 planos)",
    bandPlane1: "Plano 1 (Base fija)",
    bandPlane2: "Plano 2 (Cabezal carga)",
    bandApplyUpperLoad: "Aplicar fuerza/torque en tapa superior (arriba del Plano 2)",
    bandApplyOpposingTorques: "Aplicar torsión opuesta (+T / −T) en ambas tapas",
    bandModeFixed: "Base fija",
    bandModeWring: "Estrujar (2 extremos)",
    rigidLowerCapLabel: "Cabezal rígido inferior (FEM)",
    wringModeTitle: "Modo Estrujar / Libre (sin cara fija)",
    wringModeHint:
      "Permite rotar o empujar dos extremos en sentidos opuestos sin fijar ninguna cara (usa resortes suaves de estabilización). Requiere al menos 2 fuerzas/torques aplicados.",
    wringNeedsTwoLoads:
      "• En Modo Estrujar necesitás al menos 2 cargas o torques opuestos (Paso 3)",
    showWireframeMesh: "Mostrar malla original (wireframe)",
    emptyViewportHint:
      "Sin pieza cargada — subí un archivo .STL, .OBJ, .PLY o .STEP desde el panel izquierdo",
    noActiveResults:
      "Sin resultados en esta sesión. Ejecutá un cálculo para ver los resultados aquí.",
    helpUnitSystem:
      "Define en qué unidades están dibujadas las coordenadas del STL/STEP (milímetros o metros) y cómo se expresan las tensiones (MPa o Pa).",
    helpMeshQuality:
      "Controla cuántos elementos finitos se crean en el volumen: Baja calcula más rápido; Alta y Fina capturan mejor detalles pequeños pero tardan más.",
    helpMeshOverlay:
      "Dibuja las aristas de la malla volumétrica (tetraedros o vóxeles) encima de la pieza en la vista de preparación.",
    helpMaterial:
      "Define rigidez (módulo de Young), coeficiente de Poisson, límite elástico para calcular el factor de seguridad y densidad para el peso.",
    helpAutoRepair:
      "Cierra pequeños huecos, fusiona vértices duplicados y corrige normales invertidas al importar el archivo 3D.",
    helpElementType:
      "H8 usa vóxeles hexaédricos (obligatorio para TopOpt). C3D10/C3D4 usan tetraedros conformales con Gmsh, ideales para geometrías curvas.",
    helpBandSection:
      "Corta la pieza con 2 planos paralelos para aislar la zona donde querés concentrar la deformación o la optimización topológica.",
    helpBandMode:
      "Base fija inmoviliza todo debajo del Plano 1 y carga arriba del Plano 2. Estrujar deja ambos extremos libres y rígidos para torcerlos en sentidos opuestos.",
    helpBandAxis:
      "Eje perpendicular a ambos planos de corte (X, Y o Z).",
    helpBandPlane1:
      "Posición del primer plano de corte a lo largo del eje elegido.",
    helpBandPlane2:
      "Posición del segundo plano de corte. La región activa queda entre Plano 1 y Plano 2.",
    helpBandFixLower:
      "Empotra todos los nodos por debajo del Plano 1 (desplazamiento = 0). Desactivalo si querés usar Modo Estrujar.",
    helpBandRigidLower:
      "Multiplica por 500× la rigidez del material por debajo del Plano 1 para que toda la tapa inferior gire o se mueva en bloque.",
    helpBandRigidUpper:
      "Multiplica por 500× la rigidez del material por encima del Plano 2 para repartir la torsión o fuerza uniformemente sin aplastar ni expandir la tapa.",
    helpBandProtectTopOpt:
      "Mantiene sólidas (100% material) las zonas por debajo del Plano 1 y por encima del Plano 2 durante la optimización topológica, para que solo se quite peso en la franja central sin destruir los extremos de sujeción o carga.",
    helpFixedFaces:
      "Caras que quedan completamente inmovilizadas (como atornilladas o soldadas a una base) durante el análisis.",
    helpWringMode:
      "Estabiliza piezas sin cara fija mediante resortes suaves e Inertia Relief: el centro queda quieto mientras aplicás fuerzas o torques opuestos en dos extremos (por ej. estrujar un eje).",
    helpLoadType:
      "Compresión empuja hacia adentro de la cara; Tracción tira hacia afuera; Corte aplica fuerza tangencial; Torque gira la cara alrededor del eje.",
    helpLoadAxis:
      "Dirección de la fuerza o eje alrededor del cual gira el torque.",
    helpLoadFlip:
      "Invierte 180° el sentido de la fuerza o cambia el giro del torque (horario ↔ antihorario).",
    helpOpposingTorques:
      "Aplica automáticamente +10 N·m en la tapa superior (arriba del Plano 2) y −10 N·m en la tapa inferior (debajo del Plano 1) para estrujar la franja.",
    helpCalcFem:
      "Resuelve las ecuaciones de elasticidad lineal 3D para calcular tensiones Von Mises, desplazamientos y factor de seguridad.",
    helpTargetVolume:
      "Porcentaje de material respecto al volumen activo que querés conservar luego de aliviar peso en la optimización topológica.",
    helpCalcTopOpt:
      "Redistribuye el material mediante el algoritmo SIMP buscando la máxima rigidez posible con el porcentaje de peso elegido.",
    helpShowDeform:
      "Mueve la malla resultante según los desplazamientos calculados para visualizar cómo se flexiona o retuerce la pieza.",
    helpGhostWireframe:
      "Superpone la malla original sin deformar en líneas finas semitransparentes para comparar cuánto se movió cada zona. Desactivalo para ver solo el mapa de colores limpio.",
    helpExaggerateDeform:
      "En el extremo izquierdo (Real 1×) se muestra y anima la deformación física exacta calculada. Deslizá hacia la derecha para exagerar visualmente el movimiento en piezas rígidas sin alterar las tensiones.",
    helpRotationalWarp:
      "Aplica rotación finita de Rodrigues alrededor del eje de torsión para evitar el efecto cono artificial que produce la linealización en giros grandes.",
    helpAnimateDeform:
      "Anima cíclicamente la pieza desde su forma original hasta la deformada para distinguir la dirección del movimiento.",
    helpValidateOptimizedFem:
      "Reconstruye la pieza optimizada como sólido 3D, vuelve a mallarla y ejecuta un análisis FEM completo para verificar su resistencia real.",
    helpSolverKind:
      "Auto usa LU directo en mallas chicas (<4500 GDL) y PCG precondicionado con PyAMG en mallas más grandes.",
    helpOptimizerKind:
      "OC es muy rápido para rigidez pura con límite de volumen; MMA permite además limitar la tensión máxima Von Mises (P-norma).",
    helpFilterKind:
      "Evita patrones tablero de ajedrez. Cono + Heaviside genera bordes más nítidos 0/1 cercanos al sólido final.",
    helpStressConstraint:
      "Activa una restricción agregada (P-norma) en MMA para intentar mantener la tensión Von Mises por debajo del límite elegido.",
    helpPassiveZones:
      "Solid obliga a conservar material en esa región; Void obliga a dejarla vacía durante la optimización.",
    helpClipPlanes:
      "Cortan visualmente el modelo 3D a lo largo de X, Y o Z para inspeccionar tensiones o cavidades internas.",
    helpTopOptViewMode:
      "Voxel Isosurface muestra el campo continuo filtrado con VTK; Taubin Watertight CAD muestra la malla suavizada lista para exportar a STL.",
    helpDensityThreshold:
      "Umbral mínimo de densidad ρ (0.1 a 0.9) mostrado por Marching Cubes en la vista de vóxeles.",
    infillTitle: "Relleno / Densidad interna",
    infillPatternLabel: "Patrón de relleno",
    infillWallsLabel: "Paredes FDM",
    estimatedWeightLabel: "Peso estimado",
    measureBtn: "Medir (2 pts)",
    helpInfill:
      "Porcentaje de relleno interno para impresión 3D (5% a 100%). Al bajarlo se reduce proporcionalmente el peso y también bajan la rigidez y resistencia según el modelo celular de Gibson-Ashby.",
    helpInfillPattern:
      "Giroide reparte cargas en 3D isotrópicamente; Rejilla es estándar rápido; Panal resiste muy bien compresión.",
    helpInfillWalls:
      "Espesor de paredes sólidas exteriores (perímetros). En piezas delgadas, paredes gruesas elevan el peso y la rigidez efectiva aunque el relleno sea bajo.",
    helpMeasureBtn:
      "Activá la regla 3D para hacer clic en dos puntos (A y B) de la pieza y medir su distancia exacta y cuánto cambió (Δd) con la deformación real 1×.",
    yieldExceededWarn:
      "⚠ Tensión por encima del límite elástico (SF < 1): en la realidad la pieza cede, pandea o se aplasta plásticamente mucho más que la deformación elástica lineal mostrada.",
    colorMapTitle: "Mapa de colores",
    helpSafetyStatus:
      "Semáforo de resistencia según el Factor de Seguridad (SF): SEGURO (SF ≥ 2) tiene buen margen; CERCA DEL LÍMITE (1 ≤ SF < 2) aguanta en ensayo ideal pero puede fallar por fatiga o defectos de impresión; PELIGRO / FALLA (SF < 1) supera la resistencia del material.",
    helpSafetyFactor:
      "Factor de Seguridad (SF = Límite elástico ÷ Tensión máxima). Por ejemplo, SF = 2.0 significa que la pieza soporta el doble de la carga aplicada antes de empezar a deformarse permanentemente; SF < 1 indica que se rompe o aplasta.",
    helpMaxStress:
      "Tensión máxima equivalente (Von Mises, en MPa o Pa) soportada en el punto más exigido de la pieza. Comparala siempre contra el 'Lím' del material mostrado justo debajo.",
    helpMaxDeform:
      "Cuánto se mueve o comprime como máximo la pieza respecto a su forma original bajo la carga aplicada (a escala real 1×). Ojo: si SF < 1, en la realidad cederá o se aplastará mucho más.",
    helpDeformedDims:
      "Tamaño exterior aproximado (Ancho × Alto × Profundidad) de la pieza ya deformada a escala física real 1×. Sirve para verificar holguras con piezas vecinas.",
    helpColorMapFields:
      "Elige qué pinta la escala de colores 3D: Tensiones (zonas rojas = mayor esfuerzo), Deformación (zonas rojas = mayor movimiento) o Seguridad (cuánto margen queda en cada zona).",
    helpLargeDisplacement:
      "Cuando la pieza se mueve más de 5% de su tamaño, la geometría cambia demasiado para el cálculo lineal simple y el desplazamiento real suele ser aún mayor por pandeo o flexión no lineal.",
    helpYieldExceeded:
      "La fuerza supera el límite del material (SF < 1). En impresión 3D podés corregirlo subiendo el relleno, aumentando las paredes FDM, usando un material más resistente o engrosando la pieza.",
    helpEquilibrium:
      "Comprueba que las reacciones en los apoyos fijos equilibren exactamente las fuerzas aplicadas (tercera ley de Newton). Si aparece en verde, el cálculo es numéricamente consistente.",
    preflightBtn: "Diagnóstico Pre-Flight",
    preflightTitle: "Diagnóstico Pre-Flight del Modelo",
    preflightReady: "Listo para resolver",
    preflightWarnings: "Listo con advertencias",
    preflightBlocked: "Bloqueado: revisar errores",
    helpPreflight:
      "Audita antes de calcular la calidad de malla (Jacobiano y relación de aspecto), la escala de unidades, los modos de cuerpo rígido reales (por SVD) y la memoria estimada.",
    solverTelemetryTitle: "Telemetría del Solver",
    helpSolverTelemetry:
      "Muestra el método exacto utilizado, formulación de elemento, iteraciones, residuo relativo, estimación de condicionamiento, tiempo de resolución y versión del motor.",
    h8FormulationLabel: "Formulación H8",
    helpH8Formulation:
      "B-bar (recomendado) evita el bloqueo volumétrico y mejora la precisión en flexión y materiales cuasi-incompresibles (ν > 0.45) frente a H8 estándar.",
    meshEstimateLabel: "Tamaño est.",
    meshQualityTitle: "Calidad de malla",
    meshQualityMapBtn: "Mapa de Calidad 3D",
    meshQualityMapClose: "Cerrar mapa",
    meshQualityPoorLabel: "Elementos pobres",
    metricScaledJacobian: "Scaled Jacobian",
    metricAspectRatio: "Aspect Ratio",
    metricElementSize: "Tamaño elem.",
    helpMeshQualityMap:
      "Colorea la superficie 3D según la calidad geométrica de los elementos (Jacobiano escalado, relación de aspecto o tamaño) antes de resolver el FEM.",
    localRefinementTitle: "Refinamiento local (Gmsh)",
    helpLocalRefinement:
      "Agrega campos Distance/Threshold en Gmsh para reducir el tamaño de elemento en zonas de interés (esfera, región de cara o curvatura). Las mallas H8/HEX20 son uniformes.",
    addRefinementCurvature: "+ Curvatura (agujeros/filetes)",
    addRefinementSphere: "+ Esfera de interés",
    addRefinementFace: "+ Región de cara",
    convergenceBtn: "Estudio de Convergencia",
    convergenceTitle: "Estudio de Convergencia de Malla",
    convergenceRunning: "Calculando niveles...",
    convergenceSingularity: "Posible singularidad de tensiones detectada",
    helpConvergence:
      "Ejecuta automáticamente FEM en 3 niveles (Baja → Media → Alta) para medir cuánto cambian el desplazamiento, la energía de deformación y la tensión máxima.",
    customMaterialTitle: "Material personalizado",
    fdmOrthotropyTitle: "Ortotropía FDM (por capas)",
    layerAxisLabel: "Eje de capas",
    provenanceLabel: "Origen de datos",
    costPerKgLabel: "Costo ($/kg)",
    saveMaterialBtn: "Guardar en biblioteca",
    exportJsonBtn: "Exportar JSON",
    importJsonBtn: "Importar JSON",
    helpOrthotropy:
      "Modela impresión 3D FDM transversalmente isotrópica: reduce módulo elástico, cortante y resistencia entre capas respecto al plano de impresión.",
    pickModeFace: "Cara",
    pickModeVertex: "Vértice / Punto",
    supportFixed: "Empotrado (Fixed)",
    supportRoller: "Rodillo / Deslizante (u_n=0)",
    supportSymmetry: "Simetría (u_n=0)",
    supportPinned: "Articulado (Pinned)",
    supportDisplacement: "Desplazamiento prescrito",
    supportSetPlaceholder: "Conjunto de apoyos (opcional)",
    gravityLabel: "Gravedad / Peso propio",
    helpGravity:
      "Aplica la aceleración de la gravedad (-9.81 m/s² / -9810 mm/s²) sobre todos los elementos usando la densidad del material.",
    loadCombinationsTitle: "Combinaciones de carga",
    addCombinationBtn: "+ Combinación",
    reactionsTitle: "Reacciones y equilibrio",
    reactionsCsvBtn: "Exportar CSV",
    showReactionsLabel: "Mostrar reacciones 3D",
    reactionScaleLabel: "Escala reacciones",
    eqPassed: "Passed",
    eqWarning: "Warning",
    eqFailed: "Failed",
    scientificPostTitle: "Post-proceso científico",
    pathPlotBtn: "Curva A → B",
    htmlReportBtn: "Informe HTML/PDF",
    exportBundleBtn: "Guardar .zip",
    importBundleBtn: "Cargar .zip",
    compareJobLabel: "Comparar con",
    lockScaleLabel: "Escala bloqueada",
  },
  en: {
    appName: "Topo_Logic",
    appTagline: "3D FEM & Topology Optimization",
    skipToContent: "Skip to workspace",
    modeSimple: "Simple Mode",
    modeAdvanced: "Advanced Mode",
    project: "Project",
    newProject: "New project",
    projectName: "Project name",
    projectDescription: "Description",
    create: "Create",
    cancel: "Cancel",
    theme: "Theme",
    themeDark: "Dark",
    themeLight: "Light",
    themeSystem: "System",
    language: "Language",
    tabModel: "Model & Mesh",
    tabPhysics: "Loads & Study",
    tabResults: "Results",
    viewSetup: "Pre-Process (R3F)",
    viewResults: "Results (VTK.js)",
    viewSetupShort: "Part & Loads",
    viewResultsShort: "3D Results",
    viewSplit: "Split Compare",
    syncCamera: "Sync camera",
    uploadTitle: "Upload 3D geometry",
    uploadHint: "Drop or select .STL, .OBJ, .PLY, or .STEP/.STP files",
    unitSystem: "Unit system",
    axisConvention: "Up axis",
    autoRepair: "Tier-1 auto-repair",
    uploadAction: "Import geometry",
    watertight: "Watertight",
    openMesh: "Open mesh",
    scaleWarningTitle: "Suspicious unit scale detected",
    meshSectionTitle: "Volumetric meshing",
    elementType: "Element",
    elementSize: "Target element size",
    generateMesh: "Generate mesh",
    meshQuality: "Mesh quality",
    qualityCoarse: "Low (Fast)",
    qualityMedium: "Medium",
    qualityFine: "High",
    qualityUltra: "Fine",
    showMeshOverlay: "Show 3D mesh",
    materialTitle: "Isotropic material",
    materialPreset: "Material preset",
    regionsTitle: "Boundary regions",
    pickFloodFill: "Flood-Fill picking",
    creaseAngle: "Crease angle",
    addPlaneRegion: "Add Plane region",
    addBoxRegion: "Add Box region",
    supportsTitle: "Supports (Dirichlet)",
    loadsTitle: "Load cases (Neumann)",
    zonesTitle: "Non-design passive zones",
    studyType: "Study type",
    studyFem: "Linear Static FEM",
    studyTopOpt: "3D Topology Optimization (SIMP)",
    optimizer: "Optimizer",
    targetVolume: "Target volume fraction",
    stressConstraint: "Von Mises stress constraint (P-norm)",
    maxVonMises: "Max Von Mises stress",
    maxIterations: "Max iterations",
    runStudy: "Run study",
    cancelJob: "Cancel job",
    scalarField: "FEM field",
    fieldVonMises: "Von Mises stress",
    fieldDispMag: "Displacement |u|",
    fieldSafetyFactor: "Safety factor",
    colormap: "Colormap",
    deformScale: "Warp scale",
    animateDeform: "Animate deformation",
    ghostWireframe: "Undeformed wireframe",
    clipPlanes: "Clipping planes",
    densityThreshold: "Isosurface threshold ρ",
    probeHint: "Click surface mesh to probe nodal field value",
    probeValue: "Probed value",
    downloads: "Scientific exports",
    downloadVtu: "ParaView Volume (.vtu)",
    downloadVtp: "Surface Fields (.vtp)",
    downloadVti: "TopOpt Voxels (.vti)",
    downloadStl: "Reconstructed CAD (.stl)",
    downloadGlb: "3D Mesh (.glb)",
    analyticsDrawer: "TopOpt Convergence (Recharts)",
    chartCompliance: "Compliance / Strain Energy",
    chartMassVolume: "Volume Fraction & Remaining Mass",
    chartDensityStress: "Max Δρ & Peak Von Mises",
    massSaved: "Mass saved",
    reduction: "Reduction",
    equilibriumBalanced: "Global static equilibrium verified",
    wizardStep1: "Part",
    wizardStep2: "Fixed",
    wizardStep3: "Loads",
    wizardStep4: "Results",
    pickFixedBtn: "Select fixed face (immovable)",
    pickLoadBtn: "Select face to apply load",
    pickFixedBanner: "Click any face on the 3D part to fix it (immovable) · Esc to cancel",
    pickLoadBanner: "Click any face on the 3D part to apply force or torque · Esc to cancel",
    loadCompression: "Compression",
    loadTension: "Tension",
    loadShear: "Shear",
    loadTorque: "Torque",
    flipDirection: "Flip direction",
    axisLabel: "Direction / Axis",
    axisNormal: "Face normal",
    calcFemBtn: "Calculate Strength (FEM)",
    calcTopOptBtn: "Optimize Weight (Topology)",
    safetySafe: "Safe with margin",
    safetyWarn: "Near yield limit",
    safetyDanger: "Exceeds material limit",
    showDeform: "Show deformation",
    deformAuto: "Auto (Visual)",
    deformReal: "Real (1×)",
    exaggerateDeform: "Exaggerate deformation (visual only)",
    exaggerateHint:
      "On stiff parts real deformation is tiny; enable this only to visualize bending direction.",
    resetPartBtn: "Reset original part",
    resetShortBtn: "Reset",
    validateOptimizedFemBtn: "Validate optimized part (FEM)",
    largeDisplacementWarn:
      "Large displacement (>5% of part size). Linear FEM assumes small rotations: severe torsion produces artificial radial expansion (√(1+θ²)) and exceeds the elastic regime.",
    rotationalWarpLabel: "Rotational torsion warp (no cone artifact)",
    bandSectionTitle: "2-Plane Section Band",
    bandPlane1: "Plane 1 (Fixed base)",
    bandPlane2: "Plane 2 (Load head)",
    bandApplyUpperLoad: "Apply force/torque on upper cap (above Plane 2)",
    bandApplyOpposingTorques: "Apply opposing torsion (+T / −T) on both caps",
    bandModeFixed: "Fixed base",
    bandModeWring: "Wring (Both ends)",
    rigidLowerCapLabel: "Rigid lower cap (FEM)",
    wringModeTitle: "Wring / Free-body Mode (no fixed face)",
    wringModeHint:
      "Allows twisting or pushing both ends in opposite directions without fixing a face (stabilized with soft springs). Requires at least 2 applied forces/torques.",
    wringNeedsTwoLoads:
      "• Wring Mode requires at least 2 opposing loads or torques (Step 3)",
    showWireframeMesh: "Show original wireframe mesh",
    emptyViewportHint:
      "No part loaded — upload an .STL, .OBJ, .PLY, or .STEP file from the left panel",
    noActiveResults:
      "No active results in this session. Run a simulation to view results here.",
    helpUnitSystem:
      "Sets the length units of your imported geometry (mm or m) and output stress units (MPa or Pa).",
    helpMeshQuality:
      "Controls volumetric mesh density: Low solves fastest; High and Fine resolve thinner walls and curved details better.",
    helpMeshOverlay:
      "Overlays the 3D volumetric mesh edges over the part in the setup viewport.",
    helpMaterial:
      "Sets Young's modulus (stiffness), Poisson's ratio, yield strength for safety factors, and density for mass calculations.",
    helpAutoRepair:
      "Automatically fills minor holes, merges duplicate vertices, and fixes inverted normals upon import.",
    helpElementType:
      "H8 builds voxel hex elements (required for TopOpt). C3D10/C3D4 use Gmsh conformal tetrahedra for smooth curved geometry.",
    helpBandSection:
      "Slices the part with 2 parallel planes to isolate where deformation or topology optimization is concentrated.",
    helpBandMode:
      "Fixed base clamps everything below Plane 1 and loads above Plane 2. Wring keeps both ends free & rigid so they can twist oppositely.",
    helpBandAxis:
      "Coordinate axis perpendicular to both section planes (X, Y, or Z).",
    helpBandPlane1:
      "Position of the first cut plane along the selected axis.",
    helpBandPlane2:
      "Position of the second cut plane. The active band lies between Plane 1 and Plane 2.",
    helpBandFixLower:
      "Clamps all nodes below Plane 1 (zero displacement). Turn off for Wring mode.",
    helpBandRigidLower:
      "Scales stiffness by 500× below Plane 1 so the lower cap rotates or translates as a rigid block.",
    helpBandRigidUpper:
      "Scales stiffness by 500× above Plane 2 so torque or force is transmitted evenly without crushing or flaring the cap.",
    helpBandProtectTopOpt:
      "Keeps regions below Plane 1 and above Plane 2 100% solid during topology optimization, removing material only inside the middle band without eroding supports or load heads.",
    helpFixedFaces:
      "Faces constrained to zero displacement (bolted, welded, or clamped) during the analysis.",
    helpWringMode:
      "Stabilizes an unfixed part via soft grounding springs and rigid-body projection so opposing loads/torques twist or squeeze both ends symmetrically.",
    helpLoadType:
      "Compression pushes inward; Tension pulls outward; Shear applies tangential force; Torque twists about an axis.",
    helpLoadAxis:
      "Force direction or rotation axis for torque.",
    helpLoadFlip:
      "Reverses force direction by 180° or flips torque rotation sense (CW ↔ CCW).",
    helpOpposingTorques:
      "Applies +10 N·m on the upper cap (above Plane 2) and −10 N·m on the lower cap (below Plane 1) in one click.",
    helpCalcFem:
      "Solves 3D linear static elasticity to compute Von Mises stresses, displacements, and safety factors.",
    helpTargetVolume:
      "Target percentage of the active design volume to retain after weight optimization.",
    helpCalcTopOpt:
      "Runs 3D SIMP topology optimization to maximize stiffness for your target weight fraction.",
    helpShowDeform:
      "Deforms the 3D result mesh by the computed displacements to visualize bending or twisting.",
    helpGhostWireframe:
      "Overlays the undeformed wireframe mesh over the colored result. Keep off for a clean solid contour view.",
    helpExaggerateDeform:
      "At the leftmost position (Real 1×) the mesh shows and animates the exact physical displacement. Slide right to visually exaggerate motion on stiff parts without changing computed stresses.",
    helpRotationalWarp:
      "Applies exact Rodrigues rotation around the torsion axis to eliminate linear-FEM radial cone flaring under large twist.",
    helpAnimateDeform:
      "Smoothly oscillates between undeformed and deformed states to clarify motion direction.",
    helpValidateOptimizedFem:
      "Promotes the reconstructed TopOpt STL back into an active geometry, meshes it, and runs a fresh FEM strength check.",
    helpSolverKind:
      "Auto picks Direct LU on small systems (<4500 DOFs) and PyAMG-preconditioned PCG on larger meshes.",
    helpOptimizerKind:
      "OC is fast for compliance-only minimization; MMA also supports P-norm Von Mises stress constraints.",
    helpFilterKind:
      "Prevents checkerboarding. Cone + Heaviside yields crisper 0/1 structural boundaries.",
    helpStressConstraint:
      "Adds a relaxed P-norm Von Mises stress limit inside MMA optimization.",
    helpPassiveZones:
      "Solid keeps elements filled (100%); Void forces elements empty (keep-out) during TopOpt.",
    helpClipPlanes:
      "Slices the 3D result view along X, Y, or Z to inspect internal stress or geometry.",
    helpTopOptViewMode:
      "Voxel Isosurface renders the raw density field in VTK.js; Taubin Watertight CAD shows the smoothed printable solid.",
    helpDensityThreshold:
      "Minimum density cutoff ρ (0.1–0.9) displayed by Marching Cubes in voxel view.",
    infillTitle: "Infill / Internal Density",
    infillPatternLabel: "Infill pattern",
    infillWallsLabel: "FDM Walls",
    estimatedWeightLabel: "Estimated weight",
    measureBtn: "Measure (2 pts)",
    helpInfill:
      "Internal 3D-print infill percentage (5% to 100%). Lowering infill proportionally reduces printed weight and softens stiffness/strength using Gibson-Ashby cellular scaling.",
    helpInfillPattern:
      "Gyroid balances 3D stiffness; Grid is fast standard infill; Honeycomb excels under compression.",
    helpInfillWalls:
      "Solid outer perimeter wall thickness. On thin/small parts, thicker walls raise effective weight and stiffness even with low infill.",
    helpMeasureBtn:
      "Enable the 3D ruler to click two points (A & B) on the part and measure their exact distance and real 1× deformation change (Δd).",
    yieldExceededWarn:
      "⚠ Stress exceeds yield strength (SF < 1): in reality the part yields, buckles, or crushes plastically much more than the linear-elastic displacement shown.",
    colorMapTitle: "Color map",
    helpSafetyStatus:
      "Strength traffic light based on Safety Factor (SF): SAFE (SF ≥ 2) gives a solid margin; NEAR LIMIT (1 ≤ SF < 2) holds ideally but leaves little margin for print defects or fatigue; DANGER / FAIL (SF < 1) exceeds material yield strength.",
    helpSafetyFactor:
      "Safety Factor (SF = Yield strength ÷ Max Von Mises stress). For example, SF = 2.0 means the part resists double the applied load before permanent deformation; SF < 1 indicates yielding or crushing.",
    helpMaxStress:
      "Peak Von Mises equivalent stress (MPa or Pa) at the highest-loaded point of the part. Always compare it against the material's Yield Limit ('Lím') right below.",
    helpMaxDeform:
      "Maximum physical displacement or compression relative to the undeformed part at real 1× scale. Note: if SF < 1, real plastic deformation will be much larger.",
    helpDeformedDims:
      "Approximate outer bounding dimensions (Width × Depth × Height) of the deformed part at real 1× physical scale to check clearance with neighboring parts.",
    helpColorMapFields:
      "Selects which result paints the 3D color scale: Stress (red = highest load), Deformation (red = largest movement), or Safety Factor.",
    helpLargeDisplacement:
      "When motion exceeds 5% of part size, geometry changes appreciably for linear FEM and actual deflection may grow further due to buckling or geometric nonlinearity.",
    helpYieldExceeded:
      "Load exceeds the effective material limit (SF < 1). For 3D prints, increase infill %, add thicker perimeter walls, pick a stronger polymer/metal, or thicken the part.",
    helpEquilibrium:
      "Checks that reaction forces at fixed supports exactly balance applied external loads (Newton's 3rd law). Green confirms a numerically consistent solve.",
    preflightBtn: "Pre-Flight Check",
    preflightTitle: "Model Pre-Flight Diagnostics",
    preflightReady: "Ready to solve",
    preflightWarnings: "Ready with warnings",
    preflightBlocked: "Blocked: fix errors",
    helpPreflight:
      "Audits mesh quality (Scaled Jacobian & aspect ratio), unit scale, exact rigid-body mechanisms (via SVD), and estimated RAM before solving.",
    solverTelemetryTitle: "Solver Telemetry",
    helpSolverTelemetry:
      "Reports exact linear solver, element formulation, iteration count, relative residual, condition estimate, solve duration, and engine version.",
    h8FormulationLabel: "H8 Formulation",
    helpH8Formulation:
      "B-bar (recommended) prevents volumetric locking and improves bending accuracy for near-incompressible materials (ν > 0.45) over standard H8.",
    meshEstimateLabel: "Est. size",
    meshQualityTitle: "Mesh quality",
    meshQualityMapBtn: "3D Quality Map",
    meshQualityMapClose: "Close map",
    meshQualityPoorLabel: "Poor elements",
    metricScaledJacobian: "Scaled Jacobian",
    metricAspectRatio: "Aspect Ratio",
    metricElementSize: "Element size",
    helpMeshQualityMap:
      "Colors the 3D exterior surface by element geometric quality (Scaled Jacobian, aspect ratio, or element size) before solving FEM.",
    localRefinementTitle: "Local refinement (Gmsh)",
    helpLocalRefinement:
      "Adds Gmsh Distance/Threshold fields to shrink element size around regions of interest (sphere, face region, or curvature). Voxel H8/HEX20 grids remain uniform.",
    addRefinementCurvature: "+ Curvature (holes/fillets)",
    addRefinementSphere: "+ Sphere of interest",
    addRefinementFace: "+ Face region",
    convergenceBtn: "Convergence Study",
    convergenceTitle: "Mesh Convergence Study",
    convergenceRunning: "Solving levels...",
    convergenceSingularity: "Suspected stress singularity detected",
    helpConvergence:
      "Automatically solves FEM across 3 mesh tiers (Coarse → Medium → Fine) to track displacement, strain energy, and peak stress relative changes.",
    customMaterialTitle: "Custom material",
    fdmOrthotropyTitle: "FDM Orthotropy (layers)",
    layerAxisLabel: "Layer axis",
    provenanceLabel: "Data provenance",
    costPerKgLabel: "Cost ($/kg)",
    saveMaterialBtn: "Save to library",
    exportJsonBtn: "Export JSON",
    importJsonBtn: "Import JSON",
    helpOrthotropy:
      "Models transversely isotropic FDM 3D prints by reducing elastic modulus, shear modulus, and yield strength across the build-layer axis.",
    pickModeFace: "Face",
    pickModeVertex: "Vertex / Point",
    supportFixed: "Fixed",
    supportRoller: "Roller / Sliding (u_n=0)",
    supportSymmetry: "Symmetry (u_n=0)",
    supportPinned: "Pinned / Hinge",
    supportDisplacement: "Prescribed displacement",
    supportSetPlaceholder: "Support set name (optional)",
    gravityLabel: "Gravity / Self-weight",
    helpGravity:
      "Applies gravity acceleration (-9.81 m/s² / -9810 mm/s²) across all elements using the material density.",
    loadCombinationsTitle: "Load combinations",
    addCombinationBtn: "+ Combination",
    reactionsTitle: "Reactions & equilibrium",
    reactionsCsvBtn: "Export CSV",
    showReactionsLabel: "Show 3D reactions",
    reactionScaleLabel: "Reaction scale",
    eqPassed: "Passed",
    eqWarning: "Warning",
    eqFailed: "Failed",
    scientificPostTitle: "Scientific post-processing",
    pathPlotBtn: "Path plot A → B",
    htmlReportBtn: "HTML/PDF Report",
    exportBundleBtn: "Save .zip",
    importBundleBtn: "Load .zip",
    compareJobLabel: "Compare with",
    lockScaleLabel: "Lock color scale",
  },
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS.es;
