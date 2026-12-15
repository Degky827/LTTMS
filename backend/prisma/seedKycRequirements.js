/**
 * PROVISIONAL KYC Document Requirement Matrix Seeder (V1 / A1)
 *
 * IMPORTANT: All document requirements seeded here are PROVISIONAL based on
 * initial desk research (Step 0) and MUST be verified against field findings
 * in docs/OPEN_QUESTIONS.md. Admins can modify these at runtime via API
 * without code changes.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const { prisma, connectDB, disconnectDB } = require('../src/config/database');

const PROVISIONAL_CATEGORY_MATRIX = [
  {
    slug: 'eco_lodge',
    name: 'Eco-Lodge',
    nameAm: 'ኢኮ-ሎጅ',
    description: 'Eco-friendly lodges and lakeside accommodations around Lake Tana.',
    icon: 'lodge',
    displayOrder: 1,
    requirements: [
      {
        documentType: 'trade_licence',
        labelEn: 'Annual Trade Licence (PROVISIONAL)',
        labelAm: 'ዓመታዊ የንግድ ፈቃድ (ጊዜያዊ)',
        descriptionEn: 'Issued by Amhara/Bahir Dar Trade Bureau (verify renewal window in field check).',
        descriptionAm: 'በአማራ/ባሕር ዳር ንግድ ቢሮ የተሰጠ ዓመታዊ የንግድ ፈቃድ።',
        isRequired: true,
        requiresExpiry: true,
        displayOrder: 1
      },
      {
        documentType: 'tourism_licence',
        labelEn: 'Tourism Licence / Certificate of Competence (PROVISIONAL)',
        labelAm: 'የቱሪዝም ፈቃድ / የብቃት ማረጋገጫ (ጊዜያዊ)',
        descriptionEn: 'Issued by Ministry of Tourism or Amhara Culture & Tourism Bureau.',
        descriptionAm: 'በቱሪዝም ሚኒስቴር ወይም በአማራ ባህልና ቱሪዝም ቢሮ የተሰጠ።',
        isRequired: true,
        requiresExpiry: true,
        displayOrder: 2
      },
      {
        documentType: 'tin_certificate',
        labelEn: 'TIN Certificate (10-digit) (PROVISIONAL)',
        labelAm: 'የግብር ከፋይ መለያ ቁጥር (TIN) ሰርተፊኬት (ጊዜያዊ)',
        descriptionEn: '10-digit Taxpayer Identification Number certificate.',
        descriptionAm: 'ባለ 10 አሃዝ የግብር ከፋይ መለያ ቁጥር ማረጋገጫ።',
        isRequired: true,
        requiresExpiry: false,
        displayOrder: 3
      },
      {
        documentType: 'owner_id',
        labelEn: 'Owner ID (Kebele / Fayda / Passport) (PROVISIONAL)',
        labelAm: 'የባለቤት መታወቂያ (ቀበሌ / ፋይዳ / ፓስፖርት) (ጊዜያዊ)',
        descriptionEn: 'Only ID type and last 4 digits are stored per data minimization.',
        descriptionAm: 'የመታወቂያ ዓይነት እና የመጨረሻ 4 አሃዞች ብቻ ይቀመጣሉ።',
        isRequired: true,
        requiresExpiry: false,
        displayOrder: 4
      },
      {
        documentType: 'eco_evidence',
        labelEn: 'Environmental / Eco Practice Evidence (PROVISIONAL)',
        labelAm: 'የአካባቢ ጥበቃ / ኢኮ-ቱሪዝም ማስረጃ (ጊዜያዊ)',
        descriptionEn: 'Optional EIA clearance or sustainability evidence.',
        descriptionAm: 'አማራጭ የአካባቢ ተጽዕኖ ግምገማ ወይም የአረንጓዴ አሰራር ማስረጃ።',
        isRequired: false,
        requiresExpiry: false,
        displayOrder: 5
      }
    ]
  },
  {
    slug: 'boat_tour',
    name: 'Boat Tour',
    nameAm: 'የጀልባ ጉዞ',
    description: 'Motorboat charters, island transfers, and traditional papyrus Tankwa tours.',
    icon: 'boat',
    displayOrder: 2,
    requirements: [
      {
        documentType: 'trade_licence',
        labelEn: 'Annual Trade Licence (PROVISIONAL)',
        labelAm: 'ዓመታዊ የንግድ ፈቃድ (ጊዜያዊ)',
        descriptionEn: 'Issued by Amhara/Bahir Dar Trade Bureau.',
        descriptionAm: 'በንግድ ቢሮ የተሰጠ ዓመታዊ የንግድ ፈቃድ።',
        isRequired: true,
        requiresExpiry: true,
        displayOrder: 1
      },
      {
        documentType: 'boat_safety_permit',
        labelEn: 'Vessel Registration & Safety Permit (EMA) (PROVISIONAL)',
        labelAm: 'የጀልባ ምዝገባ እና የደህንነት ፈቃድ (ጊዜያዊ)',
        descriptionEn: 'Ethiopian Maritime Authority / inland water safety inspection & life-jacket clearance.',
        descriptionAm: 'የኢትዮጵያ ማሪታይም ባለስልጣን የደህንነት እና የህይወት አድን ጃኬት ማረጋገጫ።',
        isRequired: true,
        requiresExpiry: true,
        displayOrder: 2
      },
      {
        documentType: 'tourism_licence',
        labelEn: 'Tourism COC / Boat Association Membership (PROVISIONAL)',
        labelAm: 'የቱሪዝም ብቃት ማረጋገጫ / የጀልባ ማህበር አባልነት (ጊዜያዊ)',
        descriptionEn: 'Needs field check: Tourism COC or Lake Tana Boat Transport Owners Association card.',
        descriptionAm: 'የቱሪዝም ቢሮ ወይም የጣና ሐይቅ የጀልባ ባለንብረቶች ማህበር ማረጋገጫ።',
        isRequired: true,
        requiresExpiry: true,
        displayOrder: 3
      },
      {
        documentType: 'tin_certificate',
        labelEn: 'TIN Certificate (10-digit) (PROVISIONAL)',
        labelAm: 'የግብር ከፋይ መለያ ቁጥር (TIN) (ጊዜያዊ)',
        descriptionEn: '10-digit Taxpayer Identification Number certificate.',
        descriptionAm: 'ባለ 10 አሃዝ የግብር ከፋይ መለያ ቁጥር።',
        isRequired: true,
        requiresExpiry: false,
        displayOrder: 4
      },
      {
        documentType: 'owner_id',
        labelEn: 'Owner / Skipper ID (PROVISIONAL)',
        labelAm: 'የባለቤት / የካፒቴን መታወቂያ (ጊዜያዊ)',
        descriptionEn: 'Only ID type and last 4 digits are stored.',
        descriptionAm: 'የመታወቂያ ዓይነት እና የመጨረሻ 4 አሃዞች ብቻ ይቀመጣሉ።',
        isRequired: true,
        requiresExpiry: false,
        displayOrder: 5
      }
    ]
  },
  {
    slug: 'monastery_cultural',
    name: 'Monastery & Cultural Visit',
    nameAm: 'የገዳማት እና የባህል ጉብኝት',
    description: 'Guided heritage visits to Lake Tana island monasteries and cultural sites.',
    icon: 'church',
    displayOrder: 3,
    requirements: [
      {
        documentType: 'tourism_licence',
        labelEn: 'Tour Guide COC / Tour Operator Licence (PROVISIONAL)',
        labelAm: 'የአስጎብኚ ብቃት ማረጋገጫ (COC) / የቱሪዝም ፈቃድ (ጊዜያዊ)',
        descriptionEn: 'TVET Guiding COC or Tourism Bureau / Guide Association accreditation.',
        descriptionAm: 'የቱሪዝም አስጎብኚ የብቃት ማረጋገጫ ወይም የማህበር መታወቂያ።',
        isRequired: true,
        requiresExpiry: true,
        displayOrder: 1
      },
      {
        documentType: 'trade_licence',
        labelEn: 'Trade Licence (if business entity) (PROVISIONAL)',
        labelAm: 'የንግድ ፈቃድ (ለድርጅቶች) (ጊዜያዊ)',
        descriptionEn: 'Required for tour operators; verify solo-guide exemption in field check.',
        descriptionAm: 'ለቱር ኦፕሬተሮች አስፈላጊ ነው።',
        isRequired: false,
        requiresExpiry: true,
        displayOrder: 2
      },
      {
        documentType: 'tin_certificate',
        labelEn: 'TIN Certificate (10-digit) (PROVISIONAL)',
        labelAm: 'የግብር ከፋይ መለያ ቁጥር (TIN) (ጊዜያዊ)',
        descriptionEn: '10-digit Taxpayer Identification Number certificate.',
        descriptionAm: 'ባለ 10 አሃዝ የግብር ከፋይ መለያ ቁጥር።',
        isRequired: true,
        requiresExpiry: false,
        displayOrder: 3
      },
      {
        documentType: 'owner_id',
        labelEn: 'Owner / Guide ID (PROVISIONAL)',
        labelAm: 'የባለቤት / የአስጎብኚ መታወቂያ (ጊዜያዊ)',
        descriptionEn: 'Only ID type and last 4 digits are stored.',
        descriptionAm: 'የመታወቂያ ዓይነት እና የመጨረሻ 4 አሃዞች ብቻ ይቀመጣሉ።',
        isRequired: true,
        requiresExpiry: false,
        displayOrder: 4
      }
    ]
  },
  {
    slug: 'nature_bird_walk',
    name: 'Nature & Bird Walk',
    nameAm: 'የተፈጥሮ እና የአእዋፍ እይታ',
    description: 'Guided wetland birdwatching, biosphere trails, and Blue Nile nature walks.',
    icon: 'bird',
    displayOrder: 4,
    requirements: [
      {
        documentType: 'tourism_licence',
        labelEn: 'Guiding COC / Regional Tourism Accreditation (PROVISIONAL)',
        labelAm: 'የአስጎብኚ ብቃት ማረጋገጫ (COC) (ጊዜያዊ)',
        descriptionEn: 'Tourism Guiding COC or regional bureau registration.',
        descriptionAm: 'የቱሪዝም አስጎብኚ የብቃት ማረጋገጫ።',
        isRequired: true,
        requiresExpiry: true,
        displayOrder: 1
      },
      {
        documentType: 'trade_licence',
        labelEn: 'Trade Licence (if business entity) (PROVISIONAL)',
        labelAm: 'የንግድ ፈቃድ (ለድርጅቶች) (ጊዜያዊ)',
        descriptionEn: 'Optional for solo freelance guides pending field check.',
        descriptionAm: 'ለግል አስጎብኚዎች እንደሁኔታው አማራጭ።',
        isRequired: false,
        requiresExpiry: true,
        displayOrder: 2
      },
      {
        documentType: 'tin_certificate',
        labelEn: 'TIN Certificate (10-digit) (PROVISIONAL)',
        labelAm: 'የግብር ከፋይ መለያ ቁጥር (TIN) (ጊዜያዊ)',
        descriptionEn: '10-digit Taxpayer Identification Number certificate.',
        descriptionAm: 'ባለ 10 አሃዝ የግብር ከፋይ መለያ ቁጥር።',
        isRequired: true,
        requiresExpiry: false,
        displayOrder: 3
      },
      {
        documentType: 'owner_id',
        labelEn: 'Owner / Guide ID (PROVISIONAL)',
        labelAm: 'የባለቤት / የአስጎብኚ መታወቂያ (ጊዜያዊ)',
        descriptionEn: 'Only ID type and last 4 digits are stored.',
        descriptionAm: 'የመታወቂያ ዓይነት እና የመጨረሻ 4 አሃዞች ብቻ ይቀመጣሉ።',
        isRequired: true,
        requiresExpiry: false,
        displayOrder: 4
      },
      {
        documentType: 'eco_evidence',
        labelEn: 'Conservation / Eco Evidence (PROVISIONAL)',
        labelAm: 'የአካባቢ ጥበቃ ማስረጃ (ጊዜያዊ)',
        descriptionEn: 'Optional biosphere or conservation training certificate.',
        descriptionAm: 'አማራጭ የባዮስፌር ወይም የአካባቢ ጥበቃ ስልጠና ማስረጃ።',
        isRequired: false,
        requiresExpiry: false,
        displayOrder: 5
      }
    ]
  }
];

async function seedProvisionalKycRequirements() {
  for (const cat of PROVISIONAL_CATEGORY_MATRIX) {
    const category = await prisma.category.upsert({
      where: { slug: cat.slug },
      update: {
        name: cat.name,
        nameAm: cat.nameAm,
        description: cat.description,
        icon: cat.icon,
        displayOrder: cat.displayOrder,
        isActive: true
      },
      create: {
        slug: cat.slug,
        name: cat.name,
        nameAm: cat.nameAm,
        description: cat.description,
        icon: cat.icon,
        displayOrder: cat.displayOrder,
        isActive: true
      }
    });

    for (const req of cat.requirements) {
      await prisma.categoryDocumentRequirement.upsert({
        where: {
          categoryId_documentType: {
            categoryId: category.id,
            documentType: req.documentType
          }
        },
        update: {
          labelEn: req.labelEn,
          labelAm: req.labelAm,
          descriptionEn: req.descriptionEn,
          descriptionAm: req.descriptionAm,
          isRequired: req.isRequired,
          requiresExpiry: req.requiresExpiry,
          isProvisional: true,
          displayOrder: req.displayOrder
        },
        create: {
          categoryId: category.id,
          documentType: req.documentType,
          labelEn: req.labelEn,
          labelAm: req.labelAm,
          descriptionEn: req.descriptionEn,
          descriptionAm: req.descriptionAm,
          isRequired: req.isRequired,
          requiresExpiry: req.requiresExpiry,
          isProvisional: true,
          displayOrder: req.displayOrder
        }
      });
    }
  }

  return PROVISIONAL_CATEGORY_MATRIX.length;
}

if (require.main === module) {
  (async () => {
    await connectDB();
    const count = await seedProvisionalKycRequirements();
    console.log(`[OK] Seeded ${count} categories with PROVISIONAL KYC document requirements.`);
    await disconnectDB();
  })().catch((err) => {
    console.error('[ERROR] Provisional KYC seed failed:', err);
    process.exit(1);
  });
}

module.exports = {
  PROVISIONAL_CATEGORY_MATRIX,
  seedProvisionalKycRequirements
};
