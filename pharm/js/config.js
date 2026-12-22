// pharm data lives in pharm/data/; images are shared with the main map
window.EFOLIKNOT_MAP = {
    dataDir: 'data/', imgDir: '../img/',
    logos: { 'סופר פארם': 'superpharm.jpeg', 'גוד פארם': 'good_pharm.png', 'Be (שופרסל)': 'Be.jpeg', 'פארם פלוס (סופר ספיר)': 'sapir.png' },
    // drugstore prices are near-uniform within a chain, so narrower bands than the main map's ±3/±8
    colorBreaks: [-5, -1, 0.5, 1.5]
};
