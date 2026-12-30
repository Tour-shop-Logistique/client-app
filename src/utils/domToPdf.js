import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

const PAGE_W = 210; // mm
const PAGE_H = 297;
const MARGIN = 12; // marge haute des pages 2 et suivantes
const MAX_PIXELS = 16e6; // au-delà, Safari iOS renvoie un canvas vide

// Positions (px, depuis le haut du noeud) où changer de page : jamais au milieu
// d'un bloc `.no-break` (ligne de colis, totaux, contacts…).
const pageBreaks = (blocks, end, firstRoom, nextRoom) => {
    const cuts = [0];
    let start = 0;
    let room = firstRoom;
    while (end - start > room + 1) {
        const limit = start + room;
        const crossed = blocks.filter((b) => b.top < limit && b.bottom > limit).map((b) => b.top);
        const cut = Math.min(limit, ...crossed);
        // Bloc plus haut qu'une page : on coupe quand même, sinon boucle infinie.
        start = cut > start ? cut : limit;
        cuts.push(start);
        room = nextRoom;
    }
    return [...cuts, end];
};

// html2canvas recopie la page dans une iframe et y RECHARGE les feuilles de style
// depuis le réseau. Si le fichier ne répond pas (connexion coupée, ancien nom
// supprimé par un déploiement), la facture sort sans aucune mise en forme. On
// lui fournit donc les règles déjà chargées dans la page : fichiers <link> en
// production, balises <style> avec le serveur de développement Vite.
const loadedCss = () => Array.from(document.styleSheets).map((sheet) => {
    try {
        return Array.from(sheet.cssRules).map((rule) => rule.cssText).join('\n');
    } catch {
        return ''; // feuille d'un autre domaine (polices Google) : illisible
    }
}).join('\n');

// html2canvas mesure la ligne de base des polices avec une image témoin 1x1
// ajoutée au document. Tailwind passe les images en `display: block`, ce qui
// fausse la mesure et décale tout le texte vers le bas.
const withCaptureStyles = async (css, capture) => {
    const style = document.createElement('style');
    style.textContent = `${css}\nbody > div > img[width="1"][height="1"] { display: inline !important; }`;
    // En tête : les styles propres aux composants gardent leur priorité.
    document.head.prepend(style);
    try {
        return await capture();
    } finally {
        style.remove();
    }
};

/**
 * Capture un noeud DOM large de 210mm (la facture ReceiptA4, hors écran) et le
 * convertit en PDF A4. Si le contenu dépasse une page, il est découpé entre les
 * blocs `.no-break` ; l'en-tête du tableau et `.receipt-footer` sont répétés.
 *
 * @param {HTMLElement} node
 * @returns {Promise<Blob>} Le PDF généré
 */
export async function domNodeToPdfBlob(node) {
    if (!node) {
        throw new Error('Aucun noeud DOM fourni pour la génération du PDF');
    }

    // Mesures avant la capture, en px CSS relatifs au noeud.
    const box = node.getBoundingClientRect();
    const rel = (el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top - box.top, bottom: r.bottom - box.top };
    };
    const mm = PAGE_W / box.width; // mm par px CSS
    const pageH = PAGE_H / mm;
    const margin = MARGIN / mm;
    const footerEl = node.querySelector('.receipt-footer');
    const footer = footerEl ? rel(footerEl) : null;
    const footerH = footer ? footer.bottom - footer.top : 0;
    const theadEl = node.querySelector('thead');
    const thead = theadEl ? rel(theadEl) : null;
    const theadH = thead ? thead.bottom - thead.top : 0;
    const tableEnd = theadEl ? rel(theadEl.closest('table')).bottom : 0;
    const blocks = Array.from(node.querySelectorAll('.no-break')).map(rel);

    const css = loadedCss();
    // Mieux vaut un message d'erreur qu'une facture illisible (`.flex` : classe
    // Tailwind de la facture, absente si la feuille principale manque).
    if (!css.includes('.flex') || getComputedStyle(node).display !== 'flex') {
        throw new Error('Styles de la facture indisponibles');
    }
    const canvas = await withCaptureStyles(css, () => html2canvas(node, {
        scale: Math.min(3, Math.sqrt(MAX_PIXELS / (box.width * box.height))),
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        // Feuilles déjà recopiées, et polices web que la facture n'utilise pas.
        ignoreElements: (el) => el.tagName === 'LINK' && el.rel === 'stylesheet',
    }));
    const ratio = canvas.width / box.width;

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });

    // Dessine la bande [top, bottom] du canvas à la hauteur `y` (px) de la page.
    // JPEG : le PNG sans perte donnait des factures de 10 Mo.
    const drawBand = (top, bottom, y) => {
        const sy = Math.round(top * ratio);
        const h = Math.min(Math.round(bottom * ratio), canvas.height) - sy;
        if (h <= 0) return;
        const band = document.createElement('canvas');
        band.width = canvas.width;
        band.height = h;
        const ctx = band.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, band.width, h);
        ctx.drawImage(canvas, 0, sy, canvas.width, h, 0, 0, canvas.width, h);
        pdf.addImage(band.toDataURL('image/jpeg', 0.9), 'JPEG', 0, y * mm, PAGE_W, (h / ratio) * mm);
    };

    // 297mm tombe rarement sur un pixel entier : sans cette tolérance, le
    // dépassement d'arrondi ajoutait une deuxième page blanche.
    if (box.height <= pageH + 2) {
        drawBand(0, box.height, 0);
        return pdf.output('blob');
    }

    const bottomRoom = footerH + margin / 2;
    const cuts = pageBreaks(blocks, footer ? footer.top : box.height, pageH - bottomRoom, pageH - bottomRoom - margin - theadH);
    for (let i = 0; i < cuts.length - 1; i += 1) {
        let y = 0;
        if (i > 0) {
            pdf.addPage();
            y = margin;
            // La page commence au milieu du tableau : on rappelle les colonnes.
            if (thead && cuts[i] > thead.top && cuts[i] < tableEnd - 1) {
                drawBand(thead.top, thead.bottom, y);
                y += theadH;
            }
        }
        drawBand(cuts[i], cuts[i + 1], y);
        if (footer) drawBand(footer.top, footer.bottom, pageH - bottomRoom);
    }
    return pdf.output('blob');
}
