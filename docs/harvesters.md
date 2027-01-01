# Harvesting machinery

Open **Model Gallery → Harvesters** to rotate and zoom in on the machines. In **Crops**, each crop lists the machine it uses and any equipment you need to buy.

Your farm starts with a grain combine. Buy other machines in **Shop → Harvesters** before planting. A single purchase covers every field, including land you buy later. Open **Crops → View harvester** to inspect the machine, check its price and buy it. The shop protects your wheat seed budget. A new season starts with the grain combine again.

Existing saves receive the machines needed for standing crops and partially sown rows at no charge. Fixed challenges and practice lessons supply their required equipment.

Use `Attachment.Harvester` in Python or TypeScript. The game chooses the vehicle by row. A wide harvest shows two machines working side by side, with the cutting or picking points aligned even when the crops differ. Your equipped tractor still determines fuel consumption, work time and wide-pass eligibility. The root lifter, cotton picker and cane cutter upgrades still apply to the same crops.

## Field guide

These original models adapt real machinery to AcreOS row spacing. The reference links show the designs behind the working parts. For instance, the game’s grape harvester has two tunnels to match the two trellises in a field row. The apple platform represents a crew-assisted picking system. The game shows the moving fruit and belts and omits the crew.

| Machine | Crops | What to look for | Reference |
| --- | --- | --- | --- |
| <img src="../apps/game/public/farm/harvesters/grain.webp" width="160" alt="Grain combine"> | Wheat, barley, oats, rice, canola, soybeans | Open reel, grain tank and folded unloading auger | [John Deere combines](https://edge.machinefinderpro.deere.com/ww/en-US/faq/how-combine-harvesters-work) |
| <img src="../apps/game/public/farm/harvesters/corn.webp" width="160" alt="Corn combine"> | Corn | Tapered row dividers and snapping rolls | [John Deere corn combines](https://edge.machinefinderpro.deere.com/ww/en-US/faq/corn-combine-harvester) |
| <img src="../apps/game/public/farm/harvesters/sunflower.webp" width="160" alt="Sunflower combine"> | Sunflowers | Raised reel and narrow collection pans | [CLAAS SUNSPEED](https://www.claas.com/caas/claas/media/66226/data/d9428f021a68f180b0cdc640e734a89a#page=28) |
| <img src="../apps/game/public/farm/harvesters/pea.webp" width="160" alt="Pea viner"> | Peas | Rotating vining drum and elevator | [PGRO Vining Guide](https://www.pgro.org/downloads/PGRO-VINING-GUIDE-2015.pdf#page=17) |
| <img src="../apps/game/public/farm/harvesters/carrot.webp" width="160" alt="Carrot top-lifter"> | Carrots | Four pairs of lifting belts and a discharge elevator | [Dewulf ZK4](https://www.dewulfgroup.com/en/product/harvesting/top-lifting-harvesters/self-propelled/zk4/) |
| <img src="../apps/game/public/farm/harvesters/sieve.webp" width="160" alt="Sieving harvester"> | Potatoes, onions | Lifting shares and a slatted conveyor | [GRIMME harvesters](https://products.grimme.com/en/o/kartoffeltechnik/selbstfahrende-erntetechnik-kartoffel) |
| <img src="../apps/game/public/farm/harvesters/beet.webp" width="160" alt="Sugar beet harvester"> | Sugar beets | Three axles, cleaning turbine and high bunker | [ROPA Tiger 6](https://www.ropa-maschinenbau.de/en/products/beet-harvesters/tiger-6/) |
| <img src="../apps/game/public/farm/harvesters/lettuce.webp" width="160" alt="Lettuce harvester"> | Lettuce | Oscillating knife and covered packing deck | [Ortomec 9000](https://www.ortomec.com/en/harvesters/lattuga/harvester-9000/) |
| <img src="../apps/game/public/farm/harvesters/tomato.webp" width="160" alt="Tomato harvester"> | Tomatoes | Shaker, sorting belt and side conveyor | [POMAC tomato harvesters](https://www.pomac.it/index.php/en/products/tomato-harvesters) |
| <img src="../apps/game/public/farm/harvesters/cotton.webp" width="160" alt="Cotton module picker"> | Cotton | Spindles, air ducts and a round module chamber | [John Deere CP770](https://www.deere.com/assets/pdfs/common/qrg/rpg-nx549012r3-cp770-cotton-picker-sn-248999.pdf#page=3) |
| <img src="../apps/game/public/farm/harvesters/cane.webp" width="160" alt="Sugarcane harvester"> | Sugarcane | Tall topper, base cutters and rear elevator | [Case IH Austoft](https://www.caseih.com/en-us/unitedstates/products/harvesting/austoft-cane-harvesters) |
| <img src="../apps/game/public/farm/harvesters/strawberry.webp" width="160" alt="Strawberry picking robot"> | Strawberries | Twelve picking arms under a low gantry | [Agrobot E-Series](https://www.agrobot.com/e-series) |
| <img src="../apps/game/public/farm/harvesters/grape.webp" width="160" alt="Grape straddle harvester"> | Grapes | Shaker rods, collection baskets and overhead bins | [New Holland Braud](https://agriculture.newholland.com/en-us/nar/products/grape-and-olive-harvesters/braud-compact-series-grape-harvester) |
| <img src="../apps/game/public/farm/harvesters/apple.webp" width="160" alt="Apple picking platform"> | Apples | Belts at two heights and a rotating bin filler | [Munckhof Pluk-O-Trak](https://npseymour.co.uk/pluk-o-trak-junior-trialled-in-herefordshire-and-kent/) |
