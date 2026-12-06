const { prisma } = require('../config/database');
const logger = require('../utils/logger');

const slugify = (text) => {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[\s\W-]+/g, '-')
    .replace(/^-+|-+$/g, '');
};

/**
 * Checks if targetParentId is a descendant of categoryId to prevent circular loops
 */
const wouldCreateCircularLoop = async (categoryId, candidateParentId) => {
  if (!candidateParentId) return false;
  const cid = String(categoryId);
  if (cid === String(candidateParentId)) return true;

  let current = await prisma.category.findUnique({ where: { id: String(candidateParentId) } });
  const visited = new Set([cid]);

  while (current && current.parentCategoryId) {
    const parentIdStr = current.parentCategoryId.toString();
    if (visited.has(parentIdStr)) {
      return true;
    }
    visited.add(parentIdStr);
    current = await prisma.category.findUnique({ where: { id: parentIdStr } });
  }

  return false;
};

// @desc    Get all categories (flat or tree view)
// @route   GET /api/v1/categories
// @access  Public
exports.getCategories = async (req, res) => {
  try {
    const where = {};
    const isAdmin = req.user && ['admin', 'super_admin'].includes(req.user.role);

    if (!isAdmin) {
      where.isActive = true;
    } else if (req.query.isActive !== undefined) {
      where.isActive = req.query.isActive === 'true';
    }

    if (req.query.parent === 'null') {
      where.parentCategoryId = null;
    } else if (req.query.parent) {
      where.parentCategoryId = String(req.query.parent);
    }

    const categories = await prisma.category.findMany({
      where,
      include: { parentCategory: { select: { id: true, name: true, slug: true } } },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }]
    });

    if (req.query.tree === 'true') {
      const allCategories = await prisma.category.findMany({
        where: isAdmin ? {} : { isActive: true },
        orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }]
      });

      const roots = allCategories.filter((c) => !c.parentCategoryId);
      const tree = roots.map((root) => ({
        ...root,
        subcategories: allCategories.filter(
          (c) => c.parentCategoryId && c.parentCategoryId.toString() === root.id.toString()
        )
      }));

      return res.status(200).json({
        success: true,
        count: tree.length,
        data: tree
      });
    }

    res.status(200).json({
      success: true,
      count: categories.length,
      data: categories
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Get single category by id or slug
// @route   GET /api/v1/categories/:id
// @access  Public
exports.getCategory = async (req, res) => {
  try {
    const { id } = req.params;

    const category = await prisma.category.findFirst({
      where: {
        OR: [
          { id: String(id) },
          { slug: String(id).toLowerCase() }
        ]
      },
      include: { parentCategory: { select: { id: true, name: true, slug: true } } }
    });

    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    const subcategories = await prisma.category.findMany({
      where: {
        parentCategoryId: category.id,
        isActive: true
      },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }]
    });

    res.status(200).json({
      success: true,
      data: {
        ...category,
        subcategories
      }
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Create category or subcategory
// @route   POST /api/v1/categories
// @access  Private (Admin, Super Admin)
exports.createCategory = async (req, res) => {
  try {
    const { name, slug: rawSlug, description, icon, image, parentCategory, parentCategoryId, isActive, displayOrder } = req.body;
    const slug = rawSlug ? slugify(rawSlug) : slugify(name);

    const existing = await prisma.category.findFirst({
      where: { OR: [{ name }, { slug }] }
    });

    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'A category with this name or slug already exists'
      });
    }

    const resolvedParentId = parentCategoryId || parentCategory || null;
    if (resolvedParentId) {
      const parent = await prisma.category.findUnique({ where: { id: String(resolvedParentId) } });
      if (!parent) {
        return res.status(400).json({ success: false, message: 'Parent category not found' });
      }
    }

    const category = await prisma.category.create({
      data: {
        name,
        slug,
        description: description || null,
        icon: icon || null,
        image: image || null,
        parentCategoryId: resolvedParentId ? String(resolvedParentId) : null,
        isActive: isActive !== undefined ? Boolean(isActive) : true,
        displayOrder: displayOrder !== undefined ? Number(displayOrder) : 0
      }
    });

    logger.info({
      action: 'category.create',
      categoryId: category.id,
      name: category.name,
      adminId: req.user.id || req.user._id
    }, 'Category created by admin');

    res.status(201).json({
      success: true,
      data: category
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Update category
// @route   PATCH /api/v1/categories/:id
// @access  Private (Admin, Super Admin)
exports.updateCategory = async (req, res) => {
  try {
    const id = String(req.params.id);
    const category = await prisma.category.findUnique({ where: { id } });

    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    const updateData = {};
    const { name, slug, description, icon, image, parentCategory, parentCategoryId, isActive, displayOrder } = req.body;

    if (name !== undefined) updateData.name = name;
    if (description !== undefined) updateData.description = description;
    if (icon !== undefined) updateData.icon = icon;
    if (image !== undefined) updateData.image = image;
    if (isActive !== undefined) updateData.isActive = Boolean(isActive);
    if (displayOrder !== undefined) updateData.displayOrder = Number(displayOrder);

    if (slug) {
      const normalizedSlug = slugify(slug);
      const conflict = await prisma.category.findFirst({
        where: {
          slug: normalizedSlug,
          id: { not: category.id }
        }
      });
      if (conflict) {
        return res.status(400).json({ success: false, message: 'Category slug already in use' });
      }
      updateData.slug = normalizedSlug;
    }

    const nextParentId = parentCategoryId !== undefined ? parentCategoryId : parentCategory;
    if (nextParentId !== undefined) {
      if (nextParentId) {
        const isCircular = await wouldCreateCircularLoop(category.id, nextParentId);
        if (isCircular) {
          return res.status(400).json({
            success: false,
            message: 'Invalid parent category: would create a circular reference',
            code: 'CIRCULAR_CATEGORY_RELATIONSHIP'
          });
        }
      }
      updateData.parentCategoryId = nextParentId ? String(nextParentId) : null;
    }

    const updated = await prisma.category.update({
      where: { id },
      data: updateData
    });

    logger.info({
      action: 'category.update',
      categoryId: updated.id,
      adminId: req.user.id || req.user._id
    }, 'Category updated by admin');

    res.status(200).json({
      success: true,
      data: updated
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Delete category (safe deletion rules)
// @route   DELETE /api/v1/categories/:id
// @access  Private (Admin, Super Admin)
exports.deleteCategory = async (req, res) => {
  try {
    const id = String(req.params.id);
    const category = await prisma.category.findUnique({ where: { id } });

    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    const childCategoriesCount = await prisma.category.count({
      where: { parentCategoryId: category.id }
    });

    if (childCategoriesCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete category: ${childCategoriesCount} subcategory(ies) belong to this category. Delete or reassign subcategories first.`,
        code: 'CATEGORY_HAS_CHILDREN'
      });
    }

    const servicesCount = await prisma.service.count({
      where: {
        OR: [
          { categoryRefId: category.id },
          { subcategoryId: category.id },
          { category: category.slug }
        ]
      }
    });

    if (servicesCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete category: ${servicesCount} tourism service(s) currently reference this category.`,
        code: 'CATEGORY_IN_USE'
      });
    }

    await prisma.category.delete({ where: { id } });

    logger.info({
      action: 'category.delete',
      categoryId: id,
      adminId: req.user.id || req.user._id
    }, 'Category safely deleted');

    res.status(200).json({
      success: true,
      message: 'Category deleted successfully',
      data: {}
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};

// @desc    Toggle category active status
// @route   PATCH /api/v1/categories/:id/status
// @access  Private (Admin, Super Admin)
exports.toggleCategoryStatus = async (req, res) => {
  try {
    const id = String(req.params.id);
    const existing = await prisma.category.findUnique({ where: { id } });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    const isActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : !existing.isActive;
    const category = await prisma.category.update({
      where: { id },
      data: { isActive }
    });

    res.status(200).json({
      success: true,
      message: `Category ${category.isActive ? 'activated' : 'deactivated'}`,
      data: category
    });
  } catch (err) {
    res.status(400).json({ success: false, message: err.message });
  }
};
