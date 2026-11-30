import { pool } from './db.js';

export async function seedIfEmpty() {
  const { rows: existing } = await pool.query('SELECT id FROM restaurant_profile WHERE id = 1');
  if (existing.length > 0) {
    return;
  }

  const now = new Date().toISOString();

  // 1. Restaurant Profile
  await pool.query(
    `INSERT INTO restaurant_profile (id, name, tagline, city, cuisine, gst_rate, upi_id, primary_color, default_kitchen_lang)
     VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      'Rasa & Spice Kitchen',
      'Voice-First Maharashtrian & North Indian Dining',
      'Pune, Maharashtra',
      'Maharashtrian • North Indian • Café',
      0.05,
      'rasaspice@okaxis',
      '#C2410C',
      'mr',
    ]
  );

  // 2. Categories
  const categories = [
    { id: 'cat-maha', name: 'Maharashtrian Specials', name_hi: 'महाराष्ट्रीयन स्पेशल', name_mr: 'महाराष्ट्रीयन स्पेशल', sort_order: 1 },
    { id: 'cat-starters', name: 'Starters & Chaat', name_hi: 'स्टार्टर्स और चाट', name_mr: 'स्टार्टर्स आणि चाट', sort_order: 2 },
    { id: 'cat-mains', name: 'Main Course', name_hi: 'मुख्य भोजन', name_mr: 'मुख्य जेवण', sort_order: 3 },
    { id: 'cat-breads', name: 'Breads & Rice', name_hi: 'रोटी और चावल', name_mr: 'पोळी, भाकरी आणि भात', sort_order: 4 },
    { id: 'cat-beverages', name: 'Beverages', name_hi: 'पेय', name_mr: 'पेये', sort_order: 5 },
    { id: 'cat-desserts', name: 'Desserts', name_hi: 'मिठाई', name_mr: 'गोड पदार्थ', sort_order: 6 },
  ];

  for (const c of categories) {
    await pool.query(
      `INSERT INTO menu_categories (id, name, name_hi, name_mr, sort_order) VALUES ($1, $2, $3, $4, $5)`,
      [c.id, c.name, c.name_hi, c.name_mr, c.sort_order]
    );
  }

  // 3. Reusable Customization Groups
  const groups = [
    {
      id: 'cg-spice',
      name: 'Spice Level',
      name_hi: 'तीखापन',
      name_mr: 'तिखटपणा',
      type: 'single',
      required: true,
      options: [
        { id: 'sp-mild', label: 'Mild / Less Spicy', label_hi: 'कम तीखा', label_mr: 'कमी तिखट', price_delta: 0 },
        { id: 'sp-med', label: 'Medium Traditional', label_hi: 'मध्यम तीखा', label_mr: 'मध्यम तिखट', price_delta: 0 },
        { id: 'sp-extra', label: 'Extra Spicy (Kolhapuri)', label_hi: 'ज़्यादा तीखा', label_mr: 'जास्त तिखट (झणझणीत)', price_delta: 0 },
      ],
    },
    {
      id: 'cg-prep',
      name: 'Preparation Preferences',
      name_hi: 'बनाने की पसंद',
      name_mr: 'तयारीची पसंती',
      type: 'multiple',
      required: false,
      options: [
        { id: 'pr-no-onion', label: 'No Onion', label_hi: 'बिना प्याज़', label_mr: 'कांद्याशिवाय', price_delta: 0 },
        { id: 'pr-no-garlic', label: 'No Garlic (Jain Style)', label_hi: 'बिना लहसुन', label_mr: 'लसणाशिवाय', price_delta: 0 },
        { id: 'pr-less-oil', label: 'Less Oil', label_hi: 'कम तेल', label_mr: 'कमी तेल', price_delta: 0 },
      ],
    },
    {
      id: 'cg-misal-extras',
      name: 'Misal Add-ons',
      name_hi: 'मिसल एक्स्ट्रा',
      name_mr: 'मिसळ एक्स्ट्रा',
      type: 'multiple',
      required: false,
      options: [
        { id: 'ex-pav', label: 'Extra Pav Pair (2 pcs)', label_hi: 'एक्स्ट्रा पाव (२)', label_mr: 'एक्स्ट्रा पाव जोडी (२)', price_delta: 20 },
        { id: 'ex-dahi', label: 'Curd Bowl (Dahi)', label_hi: 'दही कटोरी', label_mr: 'दही वाटी', price_delta: 25 },
        { id: 'ex-farsan', label: 'Extra Farsan', label_hi: 'एक्स्ट्रा फरसाण', label_mr: 'एक्स्ट्रा फरसाण', price_delta: 20 },
        { id: 'ex-butter', label: 'Amul Butter Pav', label_hi: 'बटर पाव', label_mr: 'बटर पाव', price_delta: 15 },
      ],
    },
    {
      id: 'cg-chai-sugar',
      name: 'Sugar Preference',
      name_hi: 'चीनी की पसंद',
      name_mr: 'साखरेची पसंती',
      type: 'single',
      required: false,
      options: [
        { id: 'su-normal', label: 'Regular Sugar', label_hi: 'सामान्य चीनी', label_mr: 'नेहमीची साखर', price_delta: 0 },
        { id: 'su-less', label: 'Less Sugar', label_hi: 'कम चीनी', label_mr: 'कमी साखर', price_delta: 0 },
        { id: 'su-none', label: 'Sugar-Free', label_hi: 'बिना चीनी', label_mr: 'साखरेविना', price_delta: 0 },
      ],
    },
  ];

  for (const g of groups) {
    await pool.query(
      `INSERT INTO customization_groups (id, name, name_hi, name_mr, type, required, options_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
      [g.id, g.name, g.name_hi, g.name_mr, g.type, g.required, JSON.stringify(g.options)]
    );
  }

  // 4. Menu Items (14 Rich Seeded Dishes)
  const items = [
    {
      id: 'dish-misal',
      category_id: 'cat-maha',
      name: 'Puneri Misal Pav',
      name_hi: 'पुणेरी मिसल पाव',
      name_mr: 'पुणेरी मिसळ पाव',
      synonyms: ['misal', 'misal pav', 'missal', 'मिसळ', 'मिसल', 'मिसळ पाव', 'tarri misal'],
      description: 'Spicy sprouted moth-bean curry topped with crunchy farsan, onions, coriander, lemon, and two warm ladi pavs.',
      price: 110,
      stock: 4,
      is_veg: true,
      is_popular: true,
      spice_level: 'spicy',
      portion_size: '1 Full Plate (2 Pav)',
      prep_time_mins: 10,
      image_url: '/images/misal-pav.jpg',
      attributes: {
        'Serving Style': 'Puneri Tarri + Sample',
        'Includes': '2 Ladi Pav, Lemon, Onion',
        'Allergens': 'Gluten, Chickpea flour',
        'Dietary': 'Vegan without Dahi',
      },
      customization_group_ids: ['cg-spice', 'cg-prep', 'cg-misal-extras'],
    },
    {
      id: 'dish-kothimbir-vadi',
      category_id: 'cat-maha',
      name: 'Kothimbir Vadi',
      name_hi: 'कोथिम्बीर वड़ी',
      name_mr: 'कोथिंबीर वडी',
      synonyms: ['kothimbir', 'vadi', 'coriander fritters', 'कोथिंबीर वडी'],
      description: 'Crispy pan-seared Maharashtrian coriander & besan squares tempered with sesame seeds and served with green chutney.',
      price: 120,
      stock: 18,
      is_veg: true,
      is_popular: true,
      spice_level: 'mild',
      portion_size: '6 Pieces',
      prep_time_mins: 12,
      image_url: '/images/kothimbir-vadi.jpg',
      attributes: {
        'Cooking Method': 'Steamed & Shallow Fried',
        'Jain Option': 'Yes (No Garlic)',
        'Gluten-Free': 'Yes',
      },
      customization_group_ids: ['cg-prep'],
    },
    {
      id: 'dish-sabudana',
      category_id: 'cat-maha',
      name: 'Sabudana Khichdi',
      name_hi: 'साबूदाना खिचड़ी',
      name_mr: 'साबुदाणा खिचडी',
      synonyms: ['sabudana', 'khichdi', 'fasting food', 'upvas', 'साबुदाणा खिचडी'],
      description: 'Fluffy soaked tapioca pearls tossed with roasted crushed peanuts, cumin, green chillies, and served with sweet curd.',
      price: 95,
      stock: 15,
      is_veg: true,
      is_popular: false,
      spice_level: 'mild',
      portion_size: '1 Bowl + Dahi',
      prep_time_mins: 10,
      image_url: '/images/sabudana-khichdi.jpg',
      attributes: {
        'Upvas Friendly': 'Yes (Sendha Namak)',
        'Allergens': 'Peanuts, Dairy (Curd)',
        'Gluten-Free': 'Yes',
      },
      customization_group_ids: ['cg-spice'],
    },
    {
      id: 'dish-pav-bhaji',
      category_id: 'cat-starters',
      name: 'Mumbai Butter Pav Bhaji',
      name_hi: 'मुंबई बटर पाव भाजी',
      name_mr: 'मुंबई बटर पाव भाजी',
      synonyms: ['pav bhaji', 'bhaji', 'पाव भाजी', 'पावभाजी'],
      description: 'Slow-mashed spiced vegetable medley finished with generous Amul butter, served with two toasted buttered pavs.',
      price: 150,
      stock: 22,
      is_veg: true,
      is_popular: true,
      spice_level: 'medium',
      portion_size: '1 Plate (2 Butter Pav)',
      prep_time_mins: 14,
      image_url: '/images/pav-bhaji.jpg',
      attributes: {
        'Butter Style': 'Amul Salted Butter',
        'Kid Friendly': 'Yes (ask for Mild)',
        'Jain Available': 'Yes',
      },
      customization_group_ids: ['cg-spice', 'cg-prep', 'cg-misal-extras'],
    },
    {
      id: 'dish-paneer-tikka',
      category_id: 'cat-starters',
      name: 'Tandoori Paneer Tikka',
      name_hi: 'तंदूरी पनीर टिक्का',
      name_mr: 'तंदुरी पनीर टिक्का',
      synonyms: ['paneer tikka', 'tikka', 'पनीर टिक्का', 'starter'],
      description: 'Char-grilled malai cottage cheese cubes marinated in hung curd, Kashmiri chilli, and carom seeds with mint chutney.',
      price: 240,
      stock: 14,
      is_veg: true,
      is_popular: true,
      spice_level: 'medium',
      portion_size: '8 Skewered Cubes',
      prep_time_mins: 18,
      image_url: '/images/paneer-tikka.jpg',
      attributes: {
        'Cooking': 'Clay Tandoor Charcoal',
        'Protein': 'High Protein (24g)',
        'Gluten-Free': 'Yes',
      },
      customization_group_ids: ['cg-spice', 'cg-prep'],
    },
    {
      id: 'dish-pithla-bhakri',
      category_id: 'cat-mains',
      name: 'Zunka Bhakri & Thecha Thali',
      name_hi: 'झुणका भाकरी थाली',
      name_mr: 'झुणका भाकरी आणि ठेचा',
      synonyms: ['pithla', 'zunka', 'bhakri', 'thecha', 'झुणका भाकरी', 'पिठलं भाकरी'],
      description: 'Rustic spiced gram-flour zunka paired with 2 hand-patted jowar bhakris, roasted green-chilli garlic thecha, and curd.',
      price: 170,
      stock: 12,
      is_veg: true,
      is_popular: true,
      spice_level: 'spicy',
      portion_size: 'Full Rustic Platter',
      prep_time_mins: 16,
      image_url: '/images/zunka-bhakri.jpg',
      attributes: {
        'Grain': '100% Jowar Millet Bhakri',
        'Region': 'Desh / Satara Authentic',
        'Gluten-Free': 'Yes',
      },
      customization_group_ids: ['cg-spice', 'cg-prep'],
    },
    {
      id: 'dish-butter-chicken',
      category_id: 'cat-mains',
      name: 'Old Delhi Butter Chicken',
      name_hi: 'बटर चिकन',
      name_mr: 'बटर चिकन',
      synonyms: ['butter chicken', 'murgh makhani', 'chicken', 'बटर चिकन'],
      description: 'Smoky tandoori boneless chicken simmered in velvety tomato-cashew makhani gravy finished with fenugreek and cream.',
      price: 310,
      stock: 16,
      is_veg: false,
      is_popular: true,
      spice_level: 'mild',
      portion_size: 'Full Bowl (Serves 2)',
      prep_time_mins: 20,
      image_url: '/images/butter-chicken.jpg',
      attributes: {
        'Cut': 'Boneless Chicken Tikka',
        'Richness': 'Creamy & Mildly Sweet',
        'Best Paired With': 'Garlic Naan / Jeera Rice',
      },
      customization_group_ids: ['cg-spice'],
    },
    {
      id: 'dish-dal-tadka',
      category_id: 'cat-mains',
      name: 'Dhaba Dal Tadka',
      name_hi: 'ढाबा दाल तड़का',
      name_mr: 'ढाबा डाळ तडका',
      synonyms: ['dal', 'dal tadka', 'yellow dal', 'डाळ तडका', 'दाल'],
      description: 'Comforting yellow toor & moong lentils tempered with desi ghee, roasted cumin, garlic, and smoky red chillies.',
      price: 180,
      stock: 25,
      is_veg: true,
      is_popular: false,
      spice_level: 'mild',
      portion_size: 'Full Bowl (Serves 2)',
      prep_time_mins: 12,
      image_url: '/images/dal-tadka.jpg',
      attributes: {
        'Ghee': 'Pure Cow Ghee Tempering',
        'Kid Friendly': 'Yes',
        'Comfort Dish': 'Recommended for mild eaters',
      },
      customization_group_ids: ['cg-spice', 'cg-prep'],
    },
    {
      id: 'dish-garlic-naan',
      category_id: 'cat-breads',
      name: 'Butter Garlic Naan',
      name_hi: 'बटर गार्लिक नान',
      name_mr: 'बटर गार्लिक नान',
      synonyms: ['naan', 'garlic naan', 'roti', 'नान', 'रोटी'],
      description: 'Crisp-yet-pillowy tandoor flatbread brushed with melted butter and roasted minced garlic.',
      price: 65,
      stock: 40,
      is_veg: true,
      is_popular: true,
      spice_level: 'none',
      portion_size: '1 Piece (Cut in 2)',
      prep_time_mins: 6,
      image_url: '/images/garlic-naan.jpg',
      attributes: {
        'Flour': 'Refined Wheat',
        'Baked In': 'Charcoal Tandoor',
      },
      customization_group_ids: ['cg-prep'],
    },
    {
      id: 'dish-jeera-rice',
      category_id: 'cat-breads',
      name: 'Basmati Jeera Rice',
      name_hi: 'जीरा राइस',
      name_mr: 'जिरा राईस',
      synonyms: ['rice', 'jeera rice', 'chawal', 'भात', 'जिरा राईस'],
      description: 'Long-grain aged basmati rice steamed fluffy and tossed with crackling cumin seeds and fresh coriander.',
      price: 140,
      stock: 30,
      is_veg: true,
      is_popular: false,
      spice_level: 'none',
      portion_size: 'Full Bowl (Serves 2)',
      prep_time_mins: 10,
      image_url: '/images/jeera-rice.jpg',
      attributes: {
        'Rice Type': 'Aged Dehraduni Basmati',
        'Gluten-Free': 'Yes',
      },
      customization_group_ids: [],
    },
    {
      id: 'dish-chai',
      category_id: 'cat-beverages',
      name: 'Adrak Elaichi Masala Chai',
      name_hi: 'अदरक इलायची मसाला चाय',
      name_mr: 'आलं वेलची मसाला चहा',
      synonyms: ['chai', 'tea', 'chaha', 'masala chai', 'cutting', 'चाय', 'चहा'],
      description: 'Slow-brewed Assam tea infused with crushed fresh ginger, green cardamom, and creamy milk.',
      price: 40,
      stock: 50,
      is_veg: true,
      is_popular: true,
      spice_level: 'none',
      portion_size: '150ml Kulhad',
      prep_time_mins: 5,
      image_url: '/images/masala-chai.jpg',
      attributes: {
        'Served In': 'Earthen Kulhad',
        'Brew': 'Fresh Crushed Ginger',
      },
      customization_group_ids: ['cg-chai-sugar'],
    },
    {
      id: 'dish-solkadhi',
      category_id: 'cat-beverages',
      name: 'Chilled Konkani Solkadhi',
      name_hi: 'ठंडी कोंकणी सोलकढ़ी',
      name_mr: 'थंडगार कोकणी सोलकढी',
      synonyms: ['solkadhi', 'solkadi', 'kokum', 'सोलकढी'],
      description: 'Refreshing coastal digestive made from fresh coconut milk, kokum extract, garlic, and coriander.',
      price: 75,
      stock: 20,
      is_veg: true,
      is_popular: true,
      spice_level: 'none',
      portion_size: '250ml Glass',
      prep_time_mins: 3,
      image_url: '/images/solkadhi.jpg',
      attributes: {
        'Temperature': 'Chilled',
        'Benefit': 'Cooling Digestive',
        'Vegan': 'Yes (100% Coconut Milk)',
      },
      customization_group_ids: [],
    },
    {
      id: 'dish-mango-lassi',
      category_id: 'cat-beverages',
      name: 'Ratnagiri Alphonso Mango Lassi',
      name_hi: 'हापुस आम की लस्सी',
      name_mr: 'रत्नागिरी हापूस आंबा लस्सी',
      synonyms: ['lassi', 'mango lassi', 'mango', 'लस्सी', 'मँगो लस्सी'],
      description: 'Thick churned yogurt blended with sweet Ratnagiri Alphonso mango pulp and a hint of cardamom.',
      price: 110,
      stock: 14,
      is_veg: true,
      is_popular: false,
      spice_level: 'none',
      portion_size: '300ml Tall Glass',
      prep_time_mins: 4,
      image_url: '/images/mango-lassi.jpg',
      attributes: {
        'Mango Origin': 'Ratnagiri Hapus',
        'Kid Friendly': 'Yes',
      },
      customization_group_ids: ['cg-chai-sugar'],
    },
    {
      id: 'dish-puran-poli',
      category_id: 'cat-desserts',
      name: 'Ghee Puran Poli with Katachi Amti',
      name_hi: 'घी पूरन पोली',
      name_mr: 'साजूक तुपातील पुरणपोळी',
      synonyms: ['puran poli', 'dessert', 'sweet', 'पुरणपोळी', 'पूरन पोली'],
      description: 'Warm, melt-in-mouth sweet flatbread stuffed with jaggery-chana dal puran and nutmeg, glazed with pure ghee.',
      price: 130,
      stock: 10,
      is_veg: true,
      is_popular: true,
      spice_level: 'none',
      portion_size: '2 Polis + Ghee Bowl',
      prep_time_mins: 10,
      image_url: '/images/puran-poli.svg',
      attributes: {
        'Sweetener': 'Organic Kolhapur Jaggery',
        'Ghee': 'Sajuk Toop (Pure Ghee)',
      },
      customization_group_ids: [],
    },
  ];

  for (const item of items) {
    await pool.query(
      `INSERT INTO menu_items (
        id, category_id, name, name_hi, name_mr, synonyms_json, description,
        price, stock, is_veg, is_popular, spice_level, portion_size, prep_time_mins,
        image_url, attributes_json, customization_group_ids_json, available, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17::jsonb,TRUE,$18)`,
      [
        item.id,
        item.category_id,
        item.name,
        item.name_hi,
        item.name_mr,
        JSON.stringify(item.synonyms),
        item.description,
        item.price,
        item.stock,
        item.is_veg,
        item.is_popular,
        item.spice_level,
        item.portion_size,
        item.prep_time_mins,
        item.image_url,
        JSON.stringify(item.attributes),
        JSON.stringify(item.customization_group_ids),
        now,
      ]
    );
  }

  // 5. Physical Tables (1 to 8)
  const tableConfigs = [
    { num: 1, name: 'Window Booth 1', cap: 2, status: 'available', sid: null },
    { num: 2, name: 'Courtyard Table 2', cap: 4, status: 'occupied', sid: 'sess-t2' },
    { num: 3, name: 'Family Corner 3', cap: 6, status: 'available', sid: null },
    { num: 4, name: 'Center Table 4', cap: 4, status: 'available', sid: null },
    { num: 5, name: 'Patio Table 5', cap: 4, status: 'occupied', sid: 'sess-t5' },
    { num: 6, name: 'Garden Booth 6', cap: 6, status: 'available', sid: null },
    { num: 7, name: 'Chef Counter 7', cap: 2, status: 'occupied', sid: 'sess-t7' },
    { num: 8, name: 'Banquet Table 8', cap: 8, status: 'available', sid: null },
  ];
  for (const t of tableConfigs) {
    await pool.query(
      `INSERT INTO tables (table_number, name, capacity, status, current_session_id) VALUES ($1, $2, $3, $4, $5)`,
      [t.num, t.name, t.cap, t.status, t.sid]
    );
  }

  // 6. Seed realistic active & historical orders
  const oneHourAgo = new Date(Date.now() - 45 * 60 * 1000).toISOString();
  const tenMinsAgo = new Date(Date.now() - 8 * 60 * 1000).toISOString();
  const threeMinsAgo = new Date(Date.now() - 3 * 60 * 1000).toISOString();

  const seedOrders = [
    {
      id: 'ORD-1001',
      table_number: 2,
      session_id: 'sess-t2',
      customer_lang: 'en',
      status: 'preparing',
      items: [
        {
          line_id: 'l-1',
          dish_id: 'dish-butter-chicken',
          name: 'Old Delhi Butter Chicken',
          name_hi: 'बटर चिकन',
          name_mr: 'बटर चिकन',
          quantity: 1,
          base_price: 310,
          unit_price: 310,
          customizations: [{ group_id: 'cg-spice', group_name: 'Spice Level', option_id: 'sp-med', label: 'Medium Traditional', label_hi: 'मध्यम तीखा', label_mr: 'मध्यम तिखट', price_delta: 0 }],
          special_instructions: 'Serve hot with butter',
          special_instructions_mr: 'गरमागरम आणि बटर सोबत द्या',
          special_instructions_hi: 'गरमागरम बटर के साथ दें',
        },
        {
          line_id: 'l-2',
          dish_id: 'dish-garlic-naan',
          name: 'Butter Garlic Naan',
          name_hi: 'बटर गार्लिक नान',
          name_mr: 'बटर गार्लिक नान',
          quantity: 3,
          base_price: 65,
          unit_price: 65,
          customizations: [],
          special_instructions: '',
          special_instructions_mr: '',
          special_instructions_hi: '',
        },
      ],
      subtotal: 505,
      gst_amount: 25.25,
      total: 530.25,
      created_at: tenMinsAgo,
      updated_at: tenMinsAgo,
    },
    {
      id: 'ORD-1002',
      table_number: 5,
      session_id: 'sess-t5',
      customer_lang: 'hi',
      status: 'pending',
      items: [
        {
          line_id: 'l-3',
          dish_id: 'dish-pav-bhaji',
          name: 'Mumbai Butter Pav Bhaji',
          name_hi: 'मुंबई बटर पाव भाजी',
          name_mr: 'मुंबई बटर पाव भाजी',
          quantity: 2,
          base_price: 150,
          unit_price: 165,
          customizations: [
            { group_id: 'cg-spice', group_name: 'Spice Level', option_id: 'sp-mild', label: 'Mild / Less Spicy', label_hi: 'कम तीखा', label_mr: 'कमी तिखट', price_delta: 0 },
            { group_id: 'cg-misal-extras', group_name: 'Misal Add-ons', option_id: 'ex-butter', label: 'Amul Butter Pav', label_hi: 'बटर पाव', label_mr: 'बटर पाव', price_delta: 15 },
          ],
          special_instructions: 'Extra lemon slices',
          special_instructions_mr: 'जास्त लिंबू द्या',
          special_instructions_hi: 'एक्स्ट्रा नींबू दें',
        },
        {
          line_id: 'l-4',
          dish_id: 'dish-solkadhi',
          name: 'Chilled Konkani Solkadhi',
          name_hi: 'ठंडी कोंकणी सोलकढ़ी',
          name_mr: 'थंडगार कोकणी सोलकढी',
          quantity: 2,
          base_price: 75,
          unit_price: 75,
          customizations: [],
          special_instructions: '',
          special_instructions_mr: '',
          special_instructions_hi: '',
        },
      ],
      subtotal: 480,
      gst_amount: 24,
      total: 504,
      created_at: threeMinsAgo,
      updated_at: threeMinsAgo,
    },
    {
      id: 'ORD-1000',
      table_number: 7,
      session_id: 'sess-t7',
      customer_lang: 'mr',
      status: 'served',
      items: [
        {
          line_id: 'l-5',
          dish_id: 'dish-misal',
          name: 'Puneri Misal Pav',
          name_hi: 'पुणेरी मिसल पाव',
          name_mr: 'पुणेरी मिसळ पाव',
          quantity: 3,
          base_price: 110,
          unit_price: 110,
          customizations: [],
          special_instructions: 'One without onion',
          special_instructions_mr: 'एक कांद्याशिवाय',
          special_instructions_hi: 'एक बिना प्याज़',
        },
        {
          line_id: 'l-6',
          dish_id: 'dish-chai',
          name: 'Adrak Elaichi Masala Chai',
          name_hi: 'अदरक इलायची मसाला चाय',
          name_mr: 'आलं वेलची मसाला चहा',
          quantity: 3,
          base_price: 40,
          unit_price: 40,
          customizations: [],
          special_instructions: '',
          special_instructions_mr: '',
          special_instructions_hi: '',
        },
      ],
      subtotal: 450,
      gst_amount: 22.5,
      total: 472.5,
      created_at: oneHourAgo,
      updated_at: oneHourAgo,
    },
  ];

  for (const o of seedOrders) {
    await pool.query(
      `INSERT INTO orders (id, table_number, session_id, customer_lang, status, items_json, subtotal, gst_amount, total, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11)`,
      [o.id, o.table_number, o.session_id, o.customer_lang, o.status, JSON.stringify(o.items), o.subtotal, o.gst_amount, o.total, o.created_at, o.updated_at]
    );
  }

  await pool.query(
    `INSERT INTO payments (id, table_number, session_id, amount, method, split_mode, payer_label, items_covered_json, status, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
    ['PAY-9001', 7, 'sess-t7', 472.5, 'upi', 'full', 'Table 7 Guest', '[]', 'paid', oneHourAgo]
  );

  // 7. Seed Lost Demand Events
  const lostEvents = [
    ['LD-1', 'dish-misal', 'Puneri Misal Pav', 3, 6, 2, 4, 'insufficient_stock', 'dish-pav-bhaji', 'Mumbai Butter Pav Bhaji', 440, oneHourAgo],
    ['LD-2', 'dish-misal', 'Puneri Misal Pav', 6, 5, 1, 4, 'insufficient_stock', null, null, 440, tenMinsAgo],
    ['LD-3', 'dish-puran-poli', 'Ghee Puran Poli with Katachi Amti', 1, 4, 0, 4, 'sold_out', 'dish-mango-lassi', 'Ratnagiri Alphonso Mango Lassi', 520, oneHourAgo],
  ];
  for (const l of lostEvents) {
    await pool.query(
      `INSERT INTO lost_demand_events (
        id, dish_id, dish_name, table_number, requested_qty, available_qty, unfulfilled_qty,
        reason, accepted_alternative_dish_id, accepted_alternative_dish_name, estimated_lost_revenue, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      l
    );
  }
}
