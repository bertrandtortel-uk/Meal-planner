// Simple recipes of the app's own, two for each seasonal vegetable, so that the Recipes tab has ideas for any kitchen
// without Cookidoo and without the paid API. Amounts are for 2; kcal and protein are estimates for one.
import type { EQUIPMENT } from "./kitchen";

type Tool = (typeof EQUIPMENT)[number];
type Row = [vegetable: string, name: string, tools: Tool[], minutes: number, kcal: number, protein: number, ingredients: string, method: string];

const ROWS: Row[] = [
  ["asparagus", "Asparagus and egg on toast", ["Hob"], 15, 390, 21, "250 g asparagus; 4 eggs; 2 slices sourdough; 20 g parmesan; 1 tsp olive oil", "Fry the asparagus in a pan with the oil for 5 minutes. Poach the eggs on the hob. Serve on toast with the parmesan."],
  ["asparagus", "Roast asparagus and salmon tray", ["Oven"], 25, 470, 36, "250 g asparagus; 2 salmon fillets; 300 g new potatoes, halved; 1 lemon; 1 tbsp olive oil", "Roast the potatoes with the oil at 200°C for 10 minutes. Add the asparagus, salmon and lemon and roast 12 minutes more."],
  ["aubergine", "Aubergine and chickpea curry", ["Hob"], 40, 430, 15, "1 aubergine, cubed; 1 can chickpeas; 1 can chopped tomatoes; 1 onion; 2 tbsp curry paste; 150 g rice; 1 tbsp oil", "Brown the aubergine and onion in oil in a large pan. Add paste, tomatoes and chickpeas and simmer 20 minutes. Boil the rice."],
  ["aubergine", "Miso roast aubergine with rice", ["Oven", "Hob"], 45, 420, 12, "2 aubergines, halved; 2 tbsp white miso; 1 tbsp honey; 150 g rice; 100 g edamame; 1 tsp sesame seeds", "Score the aubergines and roast at 200°C for 25 minutes. Spread with miso and honey and roast 10 more. Boil the rice and edamame."],
  ["beetroot", "Beetroot, feta and lentil salad", ["Hob"], 15, 420, 21, "250 g cooked beetroot; 250 g cooked puy lentils; 80 g feta; 60 g rocket; 1 tbsp olive oil; 1 tbsp balsamic vinegar", "Warm the lentils in a pan. Toss with the sliced beetroot, rocket, oil and vinegar and crumble the feta over."],
  ["beetroot", "Roast beetroot and goat's cheese traybake", ["Oven"], 50, 460, 17, "500 g beetroot, in wedges; 1 red onion; 1 can chickpeas; 80 g goat's cheese; 1 tbsp olive oil; 1 tsp cumin", "Roast the beetroot and onion with oil and cumin at 200°C for 30 minutes. Add the chickpeas for 10 minutes, then the goat's cheese."],
  ["broad bean", "Broad bean, pea and mint risotto", ["Hob"], 35, 540, 19, "200 g broad beans; 100 g peas; 180 g risotto rice; 700 ml vegetable stock; 1 shallot; 30 g parmesan; mint", "Soften the shallot in a pan, add rice, then stock a ladle at a time for 20 minutes. Stir in beans, peas, parmesan and mint."],
  ["broad bean", "Smashed broad beans on toast", ["Hob"], 15, 370, 17, "300 g broad beans; 2 slices sourdough; 60 g feta; 1 lemon; 1 tbsp olive oil; mint", "Boil the beans for 3 minutes in a pan. Mash with oil, lemon and mint, pile on toast and add the feta."],
  ["broccoli", "Broccoli and chicken stir-fry", ["Hob"], 25, 500, 42, "1 head broccoli; 300 g chicken breast; 2 cloves garlic; 2 tbsp soy sauce; 1 tbsp ginger; 150 g noodles; 1 tbsp oil", "Fry the chicken in a hot wok, add broccoli, garlic and ginger with a splash of water. Add soy and cooked noodles."],
  ["broccoli", "Air fryer broccoli and tofu bowl", ["Air fryer", "Hob"], 30, 450, 24, "1 head broccoli; 280 g firm tofu, cubed; 2 tbsp soy sauce; 150 g rice; 1 tsp sesame oil; chilli flakes", "Air fry the tofu at 200°C for 8 minutes, add the broccoli for 7 more. Boil the rice. Dress with soy, oil and chilli."],
  ["Brussels sprout", "Sprout, bacon and chestnut pasta", ["Hob"], 25, 590, 24, "300 g Brussels sprouts, shredded; 100 g smoked bacon; 100 g chestnuts; 180 g pasta; 20 g parmesan", "Boil the pasta. Fry the bacon in a pan, add sprouts and chestnuts for 6 minutes, then toss with the pasta and parmesan."],
  ["Brussels sprout", "Air fryer sprouts with chicken thighs", ["Air fryer"], 30, 420, 38, "400 g Brussels sprouts, halved; 4 boneless chicken thighs; 1 tbsp olive oil; 1 tbsp honey; 1 tbsp mustard", "Coat everything in oil, honey and mustard. Air fry the chicken at 190°C for 10 minutes, add the sprouts and cook 12 more."],
  ["butternut squash", "Butternut squash and red lentil soup", ["Hob", "Blender"], 40, 330, 16, "500 g butternut squash, cubed; 120 g red lentils; 1 onion; 800 ml vegetable stock; 1 tsp cumin", "Soften the onion in a pan, add the rest and simmer 25 minutes. Blend until smooth."],
  ["butternut squash", "Roast butternut squash and sausage tray", ["Oven"], 50, 590, 27, "600 g butternut squash, in chunks; 6 chicken sausages; 1 red onion; 1 tbsp olive oil; sage", "Roast the squash, onion and sage with oil at 200°C for 15 minutes. Add the sausages and roast 25 more."],
  ["carrot", "Carrot, ginger and coconut soup", ["Hob", "Blender"], 35, 300, 6, "500 g carrot, sliced; 1 onion; 1 tbsp ginger; 200 ml light coconut milk; 500 ml vegetable stock", "Soften the onion and ginger in a pan, add carrot and stock and simmer 20 minutes. Add coconut milk and blend."],
  ["carrot", "Honey roast carrot and halloumi grain salad", ["Oven", "Microwave"], 35, 550, 22, "500 g carrot, in batons; 125 g halloumi; 250 g cooked grains; 1 tbsp honey; 1 tbsp olive oil; rocket", "Roast the carrot with oil and honey at 200°C for 20 minutes, add halloumi for 8. Microwave the grains and toss with rocket."],
  ["cauliflower", "Cauliflower and chickpea traybake", ["Oven"], 40, 390, 17, "1 cauliflower, in florets; 1 can chickpeas; 2 tbsp curry paste; 100 g natural yogurt; spinach", "Toss cauliflower and chickpeas in curry paste and roast at 210°C for 30 minutes. Fold in spinach and serve with yogurt."],
  ["cauliflower", "Cauliflower cheese soup", ["Hob", "Blender"], 35, 370, 19, "1 cauliflower; 1 onion; 700 ml vegetable stock; 150 ml milk; 60 g mature cheddar", "Simmer cauliflower and onion in the stock in a pan for 20 minutes. Add milk and cheese and blend."],
  ["celeriac", "Celeriac and apple soup", ["Hob", "Blender"], 40, 240, 6, "500 g celeriac, cubed; 1 apple; 1 onion; 700 ml vegetable stock; 1 tbsp olive oil", "Soften the onion in oil in a pan, add the rest and simmer 25 minutes. Blend until smooth."],
  ["celeriac", "Celeriac steaks with white bean mash", ["Oven", "Hob"], 55, 420, 17, "1 celeriac, in thick slices; 1 can butter beans; 2 cloves garlic; 2 tbsp olive oil; 1 lemon; parsley", "Brush the celeriac with oil and roast at 200°C for 40 minutes. Warm the beans and garlic in a pan and mash with lemon."],
  ["courgette", "Courgette and prawn linguine", ["Hob"], 20, 510, 32, "2 courgettes, grated; 200 g prawns; 180 g linguine; 2 cloves garlic; 1 lemon; chilli; 1 tbsp olive oil", "Boil the linguine. Fry garlic and chilli in oil in a pan, add courgette and prawns for 4 minutes, then toss with pasta and lemon."],
  ["courgette", "Courgette and feta frittata", ["Hob", "Oven"], 30, 390, 26, "2 courgettes, sliced; 6 eggs; 80 g feta; 3 spring onions; 1 tsp olive oil; mint", "Fry the courgette in an ovenproof pan. Pour in the eggs, add feta and spring onion, and finish in the oven at 180°C for 12 minutes."],
  ["cucumber", "Smashed cucumber chicken noodles", ["Hob"], 25, 480, 38, "1 cucumber; 250 g chicken breast; 150 g noodles; 2 tbsp soy sauce; 1 tbsp rice vinegar; 1 tsp sesame oil; chilli", "Poach the chicken and boil the noodles in a pan. Smash the cucumber, then toss everything with the dressing."],
  ["cucumber", "Cucumber, chickpea and feta bowls", [], 15, 400, 18, "1 cucumber; 1 can chickpeas; 200 g cherry tomatoes; 80 g feta; 1 tbsp olive oil; 1 lemon; mint", "Chop, toss with the oil and lemon, and crumble the feta over. No cooking."],
  ["fennel", "Fennel and sausage pasta", ["Hob"], 35, 610, 28, "1 fennel bulb, sliced; 4 sausages; 180 g pasta; 1 can chopped tomatoes; 2 cloves garlic", "Brown the sausage meat in a pan with the fennel and garlic, add tomatoes and simmer 15 minutes. Boil the pasta and toss."],
  ["fennel", "Roast fennel and white fish", ["Oven"], 35, 330, 33, "2 fennel bulbs, in wedges; 2 cod fillets; 200 g cherry tomatoes; 1 lemon; 1 tbsp olive oil; olives", "Roast the fennel with oil at 200°C for 15 minutes. Add the fish, tomatoes, olives and lemon and roast 12 more."],
  ["green bean", "Green bean and tuna niçoise", ["Hob"], 25, 450, 34, "200 g green beans; 300 g new potatoes; 2 eggs; 1 can tuna; 100 g cherry tomatoes; 1 tbsp olive oil; mustard", "Boil the potatoes and eggs in a pan, adding the beans for the last 4 minutes. Toss with tuna, tomatoes and dressing."],
  ["green bean", "Air fryer green beans and pork", ["Air fryer"], 25, 390, 39, "250 g green beans; 2 pork loin steaks; 2 cloves garlic; 1 tbsp soy sauce; 1 tsp sesame oil", "Coat in garlic, soy and oil. Air fry the pork at 190°C for 6 minutes, add the beans and cook 8 more."],
  ["kale", "Kale, white bean and sausage stew", ["Hob"], 35, 480, 30, "150 g kale; 1 can cannellini beans; 4 chicken sausages; 1 onion; 500 ml chicken stock", "Brown the sausages and onion in a pan, add stock and beans and simmer 15 minutes. Stir in the kale for 5."],
  ["kale", "Kale and ricotta baked eggs", ["Hob", "Oven"], 30, 350, 24, "150 g kale; 4 eggs; 100 g ricotta; 1 can chopped tomatoes; 1 clove garlic; chilli flakes", "Wilt the kale with garlic and tomatoes in an ovenproof pan. Make wells for eggs and ricotta and bake at 190°C for 12 minutes."],
  ["leek", "Leek and potato soup", ["Hob", "Blender"], 40, 280, 7, "3 leeks, sliced; 300 g potatoes; 1 onion; 800 ml vegetable stock; 15 g butter", "Soften the leeks and onion in butter in a pan, add potato and stock and simmer 20 minutes. Blend."],
  ["leek", "Creamy leek and chicken traybake", ["Oven"], 45, 480, 42, "3 leeks, sliced; 4 boneless chicken thighs; 1 can butter beans; 100 g crème fraîche; 1 tbsp mustard", "Mix everything in a dish and roast at 200°C for 35 minutes."],
  ["new potato", "Crispy new potatoes with smoked mackerel", ["Air fryer"], 30, 540, 27, "500 g new potatoes, halved; 160 g smoked mackerel; 80 g watercress; 100 g natural yogurt; 1 tsp horseradish; 1 tsp oil", "Air fry the potatoes with the oil at 200°C for 20 minutes. Toss with mackerel and watercress, with a yogurt dressing."],
  ["new potato", "New potato, pea and egg salad", ["Hob"], 25, 410, 20, "500 g new potatoes; 150 g peas; 4 eggs; 3 spring onions; 100 g natural yogurt; mustard", "Boil the potatoes and eggs in a pan, adding the peas at the end. Toss with yogurt, mustard and spring onion."],
  ["parsnip", "Curried parsnip soup", ["Hob", "Blender"], 40, 290, 6, "500 g parsnip, chopped; 1 onion; 1 tbsp curry powder; 800 ml vegetable stock; 1 tbsp oil", "Fry the onion and curry powder in oil in a pan, add parsnip and stock and simmer 25 minutes. Blend."],
  ["parsnip", "Air fryer parsnip fries with fish", ["Air fryer"], 30, 460, 34, "400 g parsnip, in fries; 2 cod fillets; 30 g breadcrumbs; 1 tbsp olive oil; 150 g peas; lemon", "Air fry the parsnip with oil at 190°C for 10 minutes. Add the crumbed fish for 10 more. Serve with peas and lemon."],
  ["pea", "Pea, mint and ham pasta", ["Hob"], 20, 530, 28, "250 g peas; 180 g pasta; 100 g cooked ham; 80 g crème fraîche; mint; lemon", "Boil the pasta, adding the peas for the last 3 minutes. Drain and fold in ham, crème fraîche, mint and lemon."],
  ["pea", "Pea and feta mash on eggs", ["Microwave", "Hob"], 15, 380, 24, "250 g peas; 60 g feta; 4 eggs; 2 slices wholemeal bread; lemon", "Microwave the peas for 3 minutes and mash with feta and lemon. Fry the eggs in a pan and serve on toast."],
  ["pumpkin", "Pumpkin and sage risotto", ["Hob"], 45, 500, 15, "400 g pumpkin, diced; 180 g risotto rice; 800 ml vegetable stock; 1 onion; 30 g parmesan; sage", "Soften onion and pumpkin in a pan, add rice, then stock a ladle at a time for 25 minutes. Finish with parmesan and sage."],
  ["pumpkin", "Roast pumpkin and black bean tacos", ["Oven"], 40, 480, 17, "500 g pumpkin, cubed; 1 can black beans; 4 small tortillas; 60 g feta; 1 lime; 1 tsp smoked paprika; 1 tbsp oil", "Roast the pumpkin with paprika and oil at 200°C for 25 minutes, adding the beans for 8. Fill the tortillas."],
  ["purple sprouting broccoli", "Purple sprouting broccoli with anchovy pasta", ["Hob"], 20, 480, 19, "250 g purple sprouting broccoli; 180 g pasta; 4 anchovies; 2 cloves garlic; chilli; 1 tbsp olive oil", "Boil the pasta, adding the broccoli for 3 minutes. Melt anchovies, garlic and chilli in oil in a pan and toss."],
  ["purple sprouting broccoli", "Roast purple sprouting broccoli and eggs", ["Oven"], 25, 340, 22, "300 g purple sprouting broccoli; 4 eggs; 20 g parmesan; 1 tbsp olive oil; lemon", "Roast the broccoli with oil at 200°C for 10 minutes. Crack in the eggs, add parmesan and roast 6 more."],
  ["radish", "Radish and salmon rice bowl", ["Hob"], 25, 540, 33, "150 g radish; 2 salmon fillets; 150 g rice; 100 g edamame; 2 tbsp soy sauce; 1 lime", "Boil the rice and edamame. Fry the salmon in a pan. Top with sliced radish, soy and lime."],
  ["radish", "Roast radishes with herby yogurt chicken", ["Oven"], 35, 390, 45, "200 g radish; 2 chicken breasts; 150 g natural yogurt; 1 tbsp olive oil; dill; lemon", "Coat the chicken in half the yogurt. Roast with the radishes and oil at 200°C for 25 minutes. Serve with the herby rest."],
  ["red cabbage", "Red cabbage and apple with pork", ["Hob"], 45, 440, 37, "400 g red cabbage, shredded; 1 apple; 1 red onion; 2 tbsp cider vinegar; 2 pork loin steaks", "Simmer cabbage, apple, onion and vinegar in a covered pan for 30 minutes. Fry the pork."],
  ["red cabbage", "Slow cooker spiced red cabbage and beans", ["Slow cooker"], 250, 310, 13, "500 g red cabbage, shredded; 1 apple; 1 can cannellini beans; 1 red onion; 2 tbsp balsamic vinegar; 1 tsp cinnamon", "Mix in the slow cooker with a splash of water and cook on high for 4 hours."],
  ["spinach", "Spinach and chickpea curry", ["Hob"], 25, 390, 17, "200 g spinach; 1 can chickpeas; 1 can chopped tomatoes; 1 onion; 2 tbsp curry paste", "Fry the onion and paste in a pan, add tomatoes and chickpeas, simmer 12 minutes and stir in the spinach."],
  ["spinach", "Spinach and ricotta jacket potatoes", ["Microwave"], 20, 410, 18, "200 g spinach; 2 baking potatoes; 150 g ricotta; 20 g parmesan; nutmeg", "Microwave the potatoes for 10 minutes, turning once. Microwave the spinach for 2, mix with ricotta and fill."],
  ["spring green", "Spring greens and egg fried rice", ["Hob"], 20, 450, 18, "200 g spring greens, shredded; 250 g cooked rice; 3 eggs; 3 spring onions; 2 tbsp soy sauce; 1 tbsp oil", "Stir-fry the greens in oil in a hot wok, add rice, then the eggs and soy."],
  ["spring green", "Spring green and butter bean broth", ["Hob"], 30, 290, 16, "200 g spring greens; 1 can butter beans; 2 carrots; 1 leek; 800 ml vegetable stock; 20 g parmesan", "Simmer the carrot and leek in stock in a pan for 10 minutes. Add beans and greens for 8. Grate over parmesan."],
  ["spring onion", "Spring onion and prawn omelette", ["Hob"], 15, 300, 30, "6 spring onions; 150 g prawns; 4 eggs; 1 tsp sesame oil; soy sauce", "Fry spring onion and prawns in oil in a pan, pour over the eggs and cook until just set."],
  ["spring onion", "Charred spring onion and halloumi wraps", ["Hob"], 20, 520, 26, "8 spring onions; 150 g halloumi; 2 wholemeal wraps; 100 g natural yogurt; lettuce; lemon", "Char the spring onions and halloumi in a griddle pan. Fill the wraps with yogurt and lettuce."],
  ["swede", "Swede and carrot mash with sausages", ["Hob", "Oven"], 40, 500, 24, "500 g swede; 2 carrots; 6 chicken sausages; 15 g butter; black pepper", "Roast the sausages at 200°C. Boil the swede and carrot in a pan for 25 minutes and mash with butter."],
  ["swede", "Slow cooker swede and beef stew", ["Slow cooker"], 380, 430, 38, "400 g swede, cubed; 350 g lean stewing beef; 2 carrots; 1 onion; 400 ml beef stock; 1 tbsp tomato puree", "Put it all in the slow cooker and cook on low for 6 hours."],
  ["sweetcorn", "Sweetcorn and chicken chowder", ["Hob"], 35, 420, 32, "2 sweetcorn cobs; 200 g chicken breast; 250 g potatoes; 1 onion; 500 ml chicken stock; 150 ml milk", "Soften the onion in a pan, add potato, chicken and stock and simmer 15 minutes. Add corn kernels and milk for 8."],
  ["sweetcorn", "Air fryer sweetcorn and bean tacos", ["Air fryer"], 20, 450, 17, "2 sweetcorn cobs; 1 can black beans; 4 small tortillas; 60 g feta; 1 lime; smoked paprika", "Air fry the cobs at 200°C for 12 minutes. Slice off the kernels, mix with beans, paprika and lime, and fill the tortillas."],
  ["tomato", "Roast tomato and butter bean bake", ["Oven"], 40, 370, 18, "500 g tomato, halved; 1 can butter beans; 2 cloves garlic; 80 g feta; 1 tbsp olive oil; basil", "Roast the tomatoes and garlic with oil at 200°C for 20 minutes, add beans and feta for 10, then basil."],
  ["tomato", "Fresh tomato and basil spaghetti", ["Hob"], 20, 450, 15, "400 g tomato, chopped; 180 g spaghetti; 2 cloves garlic; 1 tbsp olive oil; basil; 20 g parmesan", "Boil the spaghetti. Warm garlic and tomatoes in oil in a pan for 5 minutes and toss with basil and parmesan."],
  ["watercress", "Watercress soup with a soft egg", ["Hob", "Blender"], 30, 280, 14, "150 g watercress; 300 g potatoes; 1 onion; 700 ml vegetable stock; 2 eggs", "Simmer potato and onion in stock in a pan for 15 minutes, add the watercress for 2 and blend. Boil the eggs."],
  ["watercress", "Watercress, steak and new potato salad", ["Hob"], 30, 470, 38, "100 g watercress; 2 lean steaks; 300 g new potatoes; 1 tbsp olive oil; 1 tsp mustard", "Boil the potatoes. Sear the steaks in a hot pan, rest and slice. Toss with watercress, oil and mustard."],
];

export type HouseRecipe = {
  vegetable: string;
  name: string;
  equipment: Tool[];
  url: "";
  servings: 2;
  minutes: number;
  kcal: number;
  protein: number;
  ingredients: string;
  method: string;
};

export const HOUSE_RECIPES: HouseRecipe[] = ROWS.map(([vegetable, name, equipment, minutes, kcal, protein, ingredients, method]) => ({
  vegetable,
  name,
  equipment,
  url: "",
  servings: 2,
  minutes,
  kcal,
  protein,
  ingredients: ingredients.split("; ").join("\n"),
  method,
}));
