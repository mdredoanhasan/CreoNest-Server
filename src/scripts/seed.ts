import { ObjectId } from "mongodb";
import { getDatabase } from "../config/db";
import type { CategoryDocument, EditorialNoteDocument, ProductDocument } from "../types";
import { uploadImageToImgbb } from "../utils/imgbb";

const categories = [
  {
    name: "UI Kits",
    description: "Interface systems and reusable design components.",
    image: "https://images.unsplash.com/photo-1558655146-9f40138edfeb?fit=crop&w=1200&q=85&fm=jpg",
  },
  {
    name: "Templates",
    description: "Ready-to-customize templates for creative projects.",
    image: "https://images.unsplash.com/photo-1559028012-481c04fa702d?fit=crop&w=1200&q=85&fm=jpg",
  },
  {
    name: "Illustrations",
    description: "Illustrations, icons, and visual assets.",
    image: "https://images.unsplash.com/photo-1547891654-e66ed7ebb968?fit=crop&w=1200&q=85&fm=jpg",
  },
  {
    name: "Presentations",
    description: "Presentation and pitch deck resources.",
    image: "https://images.unsplash.com/photo-1552664730-d307ca884978?fit=crop&w=1200&q=85&fm=jpg",
  },
  {
    name: "Graphics",
    description: "Graphic design resources for digital projects.",
    image: "https://images.unsplash.com/photo-1549490349-8643362247b5?fit=crop&w=1200&q=85&fm=jpg",
  },
  {
    name: "Source Code",
    description: "Reusable source code and developer resources.",
    image: "https://images.unsplash.com/photo-1515879218367-8466d910aaa4?fit=crop&w=1200&q=85&fm=jpg",
  },
  {
    name: "E-books",
    description: "Digital books, guides, and learning resources.",
    image: "https://images.unsplash.com/photo-1512820790803-83ca734da794?fit=crop&w=1200&q=85&fm=jpg",
  },
];

const catalog: Array<Pick<ProductDocument,
  "name" | "category" | "shortDescription" | "fullDescription" | "price" | "tags" | "fileType"
>> = [
  {
    name: "Northstar SaaS Dashboard UI Kit",
    category: "UI Kits",
    shortDescription: "A clear, modular dashboard concept for modern SaaS products.",
    fullDescription: "An original PixelMart Studio concept for analytics, billing, team management, and project overview screens. Includes a consistent component direction and responsive layout notes. This catalog listing does not include a downloadable package yet.",
    price: 18,
    tags: ["dashboard", "saas", "ui", "product design"],
    fileType: "Design asset",
  },
  {
    name: "Fieldnotes Creative Portfolio Template",
    category: "Templates",
    shortDescription: "A calm portfolio layout for independent designers and studios.",
    fullDescription: "A portfolio concept with project stories, an about section, selected work, and a concise contact flow. Designed as a flexible starting point for creative professionals. This catalog listing does not include a downloadable package yet.",
    price: 14,
    tags: ["portfolio", "website", "creative", "template"],
    fileType: "Website template",
  },
  {
    name: "Shape Garden Illustration Collection",
    category: "Illustrations",
    shortDescription: "A bright visual direction for friendly editorial and product work.",
    fullDescription: "A curated illustration concept built around expressive shapes, warm color, and simple compositions. Suitable for landing-page art direction, editorial layouts, and social campaigns. This catalog listing does not include a downloadable package yet.",
    price: 12,
    tags: ["illustration", "editorial", "color", "visual"],
    fileType: "Illustration set",
  },
  {
    name: "Launchpad Investor Pitch Deck",
    category: "Presentations",
    shortDescription: "A focused pitch narrative for early-stage product teams.",
    fullDescription: "A presentation outline covering the problem, audience, product, market, traction, business model, and next milestones. Built to help founders tell a concise and coherent story. This catalog listing does not include a downloadable package yet.",
    price: 16,
    tags: ["pitch deck", "startup", "presentation", "business"],
    fileType: "Presentation",
  },
  {
    name: "Colorfield Social Graphics Pack",
    category: "Graphics",
    shortDescription: "A bold, flexible art direction for campaign graphics.",
    fullDescription: "A graphic direction for announcement cards, quote tiles, and promotional posts, with a vivid palette and adaptable layouts. This catalog listing does not include a downloadable package yet.",
    price: 9,
    tags: ["social media", "campaign", "graphics", "branding"],
    fileType: "Graphic asset",
  },
  {
    name: "TypeScript API Starter Blueprint",
    category: "Source Code",
    shortDescription: "A practical architecture outline for a typed API project.",
    fullDescription: "An original project blueprint covering route organization, request validation, configuration, and error handling for a TypeScript API. This catalog listing does not include a downloadable package yet.",
    price: 20,
    tags: ["typescript", "api", "backend", "developer tools"],
    fileType: "Source code",
  },
  {
    name: "Independent Creator Pricing Guide",
    category: "E-books",
    shortDescription: "A concise guide to planning sustainable digital product pricing.",
    fullDescription: "A practical guide concept covering audience research, product scope, pricing tiers, launch planning, and iteration from customer feedback. This catalog listing does not include a downloadable package yet.",
    price: 8,
    tags: ["creator", "pricing", "guide", "business"],
    fileType: "E-book",
  },
];

const editorialNotes = [
  {
    productName: "Northstar SaaS Dashboard UI Kit",
    comment: "Our concept brings analytics, billing, team management, and project overview into one clear dashboard direction.",
  },
  {
    productName: "Fieldnotes Creative Portfolio Template",
    comment: "This portfolio concept gives independent creatives a simple path from selected work to a contact page.",
  },
  {
    productName: "Shape Garden Illustration Collection",
    comment: "A bright illustration direction with a flexible visual language for editorial and product storytelling.",
  },
  {
    productName: "Launchpad Investor Pitch Deck",
    comment: "The outline keeps a startup pitch focused on the problem, product, market, and next milestones.",
  },
  {
    productName: "Colorfield Social Graphics Pack",
    comment: "A bold campaign direction designed to keep announcement and promotional graphics visually consistent.",
  },
  {
    productName: "TypeScript API Starter Blueprint",
    comment: "A practical architecture concept centered on typed routes, validation, configuration, and error handling.",
  },
  {
    productName: "Independent Creator Pricing Guide",
    comment: "This guide concept covers the key decisions creators face when planning a sustainable product price.",
  },
];

function isImgbbUrl(value: string) {
  try {
    return new URL(value).hostname.endsWith("ibb.co");
  } catch {
    return false;
  }
}

async function seedCategories() {
  const collection = (await getDatabase()).collection<CategoryDocument>("categories");
  const imageByCategory = new Map<string, string>();

  for (const category of categories) {
    const slug = category.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const existing = await collection.findOne({ slug });
    let image = existing?.image;
    if (!image || !isImgbbUrl(image)) {
      const response = await fetch(category.image);
      if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) {
        throw new Error(`Could not fetch category artwork for ${category.name}.`);
      }
      image = await uploadImageToImgbb(
        Buffer.from(await response.arrayBuffer()),
        `${slug}.jpg`,
      );
    }

    await collection.updateOne(
      { slug },
      {
        $set: { name: category.name, description: category.description, image, isActive: true },
        $setOnInsert: { slug, createdAt: new Date() },
      },
      { upsert: true },
    );
    imageByCategory.set(category.name, image);
  }

  return imageByCategory;
}

async function seedProducts(imageByCategory: Map<string, string>) {
  const collection = (await getDatabase()).collection<ProductDocument>("products");
  const editorialCollection = (await getDatabase()).collection<EditorialNoteDocument>("editorialReviews");
  const sellerId = "pixelmart-studio";
  const now = Date.now();

  for (const [index, product] of catalog.entries()) {
    const image = imageByCategory.get(product.category);
    if (!image) throw new Error(`No hosted image found for ${product.category}.`);
    const timestamp = new Date(now - (catalog.length - index) * 1000);
    const document: ProductDocument = {
      ...product,
      _id: new ObjectId(),
      sellerId,
      sellerName: "PixelMart Studio",
      thumbnail: image,
      previewImages: [image],
      fileKey: "",
      fileSize: 0,
      licenseType: "personal",
      status: "approved",
      totalSales: 0,
      averageRating: 0,
      reviewCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    await collection.updateOne(
      { name: document.name, sellerId },
      { $setOnInsert: document },
      { upsert: true },
    );
  }

  for (const note of editorialNotes) {
    const product = await collection.findOne({ name: note.productName, sellerId });
    if (!product) throw new Error(`Could not find the seeded product for editorial note: ${note.productName}.`);
    await editorialCollection.updateOne(
      { productId: product._id.toString() },
      {
        $setOnInsert: {
          _id: new ObjectId(),
          productId: product._id.toString(),
          author: "PixelMart Studio Editorial",
          comment: note.comment,
          published: true,
          createdAt: new Date(),
        },
      },
      { upsert: true },
    );
  }
}

async function seed() {
  const imageByCategory = await seedCategories();
  await seedProducts(imageByCategory);
  console.log(`Seeded ${categories.length} categories, ${catalog.length} catalog listings, and ${editorialNotes.length} editorial notes.`);
}

seed()
  .catch((error: unknown) => {
    console.error("Marketplace seed failed.", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    const database = await getDatabase().catch(() => undefined);
    if (database) await database.client.close();
  });
