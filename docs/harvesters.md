# Harvesting machinery

Open **Model Gallery → Harvesters** to rotate and zoom in on the machines. In **Crops**, each crop lists the machine it uses and any equipment you need to buy.

Your farm starts with a grain combine. Buy other machines in **Shop → Harvesters** before planting. A single purchase covers every field, including land you buy later. Open **Crops → View harvester** to inspect the machine, check its price and buy it. The shop protects your wheat seed budget. A new season starts with the grain combine again.

To buy from a script, call `farm.buy_harvester(Crop.Carrot)` in Python or `farm.buyHarvester(Crop.Carrot)` in TypeScript. `farm.has_harvester(crop)` and `farm.can_buy_harvester(crop)` (`hasHarvester` and `canBuyHarvester` in TypeScript) tell you whether you own the machine for that crop and whether you can afford it now. Scripts buy the first machine of each kind. Buy extra units in **Machines**.

## Script a specific machine

Choose **Machines**, select a harvester and choose **New script**. Under **Start with**, pick **Harvest example** and choose **Create script**. You can also link an existing harvester job. The example collects every ripe row the machine can harvest that fits in storage. Use **Run job** to test it on the current field. The script chooses the order of rows with `harvester.harvest(rows)`. Each list costs one round trip. Check compatibility and resources with `harvester.can_harvest(row)` in Python or `harvester.canHarvest(row)` in TypeScript.

You can also drive the machine yourself, as you would a tractor. Call `harvester.drive_to_field()` (`harvester.driveToField()` in TypeScript), then `harvester.move(row)` and `harvester.work()` on each section. See [Drive a harvester](fleet-plans.md#drive-a-harvester).

In a field plan, `machines.harvester("grain").run("Harvest")` calls the saved job named Harvest on your original grain combine. The wheat rotation example creates that job and calls it by its ID. **Buy extra unit** adds another machine with its own shift and service history. Reference it by name or stable ID. A single script can be linked to both units. See [Machine scripts and plans](fleet-plans.md) for examples in both languages.

## Use the Fleet screen

Open **Fleet** and select a harvester. Choose a field and **Harvest** to collect its ripe rows, or **Load script** to put the commands in your editor. The field overview shows the parking yard west of the farm. Choose another free spot under **Parking yard**, or call `harvester.park(spot)` in a harvester script. `harvester.park()` returns to the current one.

In a free Python or TypeScript script, `farm.harvest(Crop.Wheat)` sends the grain combine to harvest only wheat on the current field. The machine leaves its parking spot, works in 8 m sections and returns. Each trip reserves eight minutes each way. Stopping keeps completed work and the time reserved for both journeys. Run again to finish any gaps. The tractor keeps its attachment, position, fuel and shift.

For daily automation, select a field under **Every morning at 06:00**. Each assigned machine collects all its compatible ripe crops there, in purchase order, before tractor scripts run. A scheduled field plan takes over harvesting on that field and pauses these automatic routes. A machine with no matching work stays parked. **Schedules** lets you preview or run the morning. Full storage or an exhausted shift leaves unfinished crops in place.

Each machine shares one tank, 12-hour shift and service history across fields. Tanks refill at dawn. A mid-shift refill takes 12 minutes. After each 1,000 m, automatic service before the next section takes 30 minutes and costs $25. After three different buyers, fuel also costs $1 per litre for each complete 40 m of work. Costs settle with nightly operations, with wheat seed money protected.

Tractors on your farm cannot harvest. Update older scripts that used `Attachment.Harvester` to call `farm.harvest(crop)` or a harvester script.

## Practice and challenges

Coding practice and challenges keep the older harvest rules. There the tractor harvests with `Attachment.Harvester`, and `farm.harvest()` raises an error. Park in the garage, call `tractor.attach(Attachment.Harvester)` and work each ripe row with `tractor.work()`. Each exercise supplies the equipment its crops need.

## Older farms

The separate root lifter, cotton picker and cane cutter field upgrades have retired. The root lifter grants the potato and onion harvester and the sugar beet harvester. The picker and cutter grant the cotton and sugarcane machines. Each grant applies across the farm. Saves predating the shop also receive the machines needed for standing crops and partially sown rows. Remove calls to purchase retired gear from custom scripts. Practice and challenges supply the equipment they require.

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
