module.exports = async (ctx) => { const h = new Date().getHours(); const s = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; return s + ', ' + ctx.name + '! 👋'; };
