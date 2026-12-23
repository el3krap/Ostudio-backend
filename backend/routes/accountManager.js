// backend/routes/accountManager.js

const express = require('express');
const mongoose = require('mongoose');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;

// Cloudinary credentials are read only from backend environment variables
// (نفس المتغيرات المستخدمة في routes/manager.js).
cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
});

const router = express.Router();

const Project = require('../models/Project');
const User = require('../models/User');

const { notifyUsers, getManagerIds } = require('../utils/notify');

const {
    authenticateUser,
    requireAccountManager,
} = require('../middleware/authMiddleware');


// ======================================================
// Middleware
// ======================================================
//
// Every route in this file requires:
// 1. Valid Firebase authentication
// 2. MongoDB user
// 3. Active / approved account
// 4. account_manager role
// ======================================================

router.use(
    authenticateUser,
    requireAccountManager
);


// ======================================================
// Constants
// ======================================================

const ACTIVE_STATUSES = ['active', 'approved'];

// Vercel limits a serverless request body to ~4.5 MB,
// so the proxied upload is capped below that.
const MAX_BRIEF_SIZE_BYTES = 4 * 1024 * 1024;


// ======================================================
// Helpers
// ======================================================

function isValidObjectId(id) {
    return mongoose.Types.ObjectId.isValid(id);
}


function normalizeDate(value) {
    if (
        value === undefined ||
        value === null ||
        value === ''
    ) {
        return null;
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return null;
    }

    return date;
}


function populateProject(query) {
    return query
        .populate('createdBy', 'name email role')
        .populate('assignedCoordinator', 'name email role status')
        .populate('assignedDesigner', 'name email role')
        .populate('assignedPresenter', 'name email role');
}


function buildProjectData(body = {}) {
    const data = {};

    // --------------------------------------------------
    // Basic Project Information
    // --------------------------------------------------

    if (body.projectName !== undefined) {
        data.projectName =
            String(body.projectName).trim();
    }

    if (body.brief !== undefined) {
        data.brief =
            String(body.brief);
    }

    if (body.briefName !== undefined) {
        data.briefName =
            String(body.briefName);
    }

    // --------------------------------------------------
    // Brief File Metadata
    // The file itself is uploaded through POST
    // /projects/upload-brief (stored on Cloudinary).
    // The project stores only its URL and metadata.
    // --------------------------------------------------

    if (body.briefFileUrl !== undefined) {
        data.briefFileUrl =
            String(body.briefFileUrl || '').trim();
    }

    if (body.briefFileName !== undefined) {
        data.briefFileName =
            String(body.briefFileName || '').trim();
    }

    if (body.briefFileMimeType !== undefined) {
        data.briefFileMimeType =
            String(body.briefFileMimeType || '').trim();
    }

    if (body.briefFileSize !== undefined) {
        const size = Number(body.briefFileSize);

        if (!Number.isFinite(size) || size < 0) {
            throw new Error('Invalid brief file size.');
        }

        data.briefFileSize = size;
    }

    if (body.briefStoragePath !== undefined) {
        data.briefStoragePath =
            String(body.briefStoragePath || '').trim();
    }

    if (body.description !== undefined) {
        data.description =
            String(body.description);
    }

    // --------------------------------------------------
    // Manager Notes
    // --------------------------------------------------

    if (body.managerNotes !== undefined) {
        data.managerNotes =
            String(body.managerNotes);
    }

    // --------------------------------------------------
    // Dates
    // --------------------------------------------------

    if (body.startDate !== undefined) {
        data.startDate =
            normalizeDate(body.startDate);
    }

    if (body.deadline !== undefined) {
        data.deadline =
            normalizeDate(body.deadline);
    }

    // --------------------------------------------------
    // IMPORTANT
    // --------------------------------------------------
    //
    // These fields are intentionally NOT accepted from
    // Account Manager requests, on create or update:
    // createdBy, assignedDesigner, assignedPresenter,
    // checkpoints/progress, render/presentation approvals,
    // coordinatorNotes, isDoneAll, and project status.
    //
    // Account Manager may edit basic project information only.
    // Coordinator assignment is validated separately on creation.
    // ==================================================

    return data;
}


// ======================================================
// UPLOAD PROJECT BRIEF
// ======================================================
//
// POST /api/account-manager/projects/upload-brief
//
// multipart/form-data, field name: "file"
//
// The file is uploaded to Cloudinary (NOT the Vercel filesystem
// and NOT Firebase Storage). Same response shape as
// POST /api/manager/projects/upload-brief.
// ======================================================

const briefUploadMiddleware = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: MAX_BRIEF_SIZE_BYTES,
        files: 1,
    },
}).single('file');


function handleBriefUpload(req, res, next) {
    briefUploadMiddleware(req, res, (error) => {
        if (!error) {
            return next();
        }

        if (error instanceof multer.MulterError) {
            if (error.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({
                    success: false,
                    message: 'حجم الملف أكبر من 4 MB. اختر ملفًا أصغر.',
                });
            }

            return res.status(400).json({
                success: false,
                message: 'تعذر قراءة الملف المرفوع.',
            });
        }

        console.error('Account Manager upload parsing error:', error);

        return res.status(400).json({
            success: false,
            message: 'تعذر قراءة الملف المرفوع.',
        });
    });
}


router.post(
    '/projects/upload-brief',
    handleBriefUpload,
    async (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({
                    success: false,
                    message: 'لم يتم اختيار ملف.',
                });
            }

            const missingConfig = [
                'CLOUDINARY_CLOUD_NAME',
                'CLOUDINARY_API_KEY',
                'CLOUDINARY_API_SECRET',
            ].filter((key) => !process.env[key]);

            if (missingConfig.length) {
                console.error(
                    'Cloudinary configuration is incomplete:',
                    missingConfig.join(', ')
                );

                return res.status(503).json({
                    success: false,
                    message: 'خدمة رفع الملفات غير مهيأة على الخادم.',
                });
            }

            const safeOriginalName = String(req.file.originalname || 'brief-file')
                .replace(/[\/]/g, '_')
                .replace(/[^a-zA-Z0-9._-]/g, '_')
                .slice(0, 120);

            const uploadResult = await new Promise((resolve, reject) => {
                const uploadStream = cloudinary.uploader.upload_stream(
                    {
                        resource_type: 'auto',
                        folder: 'ostudio/briefs',
                        use_filename: false,
                        unique_filename: true,
                        filename_override: safeOriginalName,
                    },
                    (error, result) => {
                        if (error) return reject(error);

                        if (!result) {
                            return reject(
                                new Error('Cloudinary returned an empty upload result.')
                            );
                        }

                        resolve(result);
                    }
                );

                uploadStream.end(req.file.buffer);
            });

            return res.status(201).json({
                success: true,
                url: uploadResult.secure_url,
                fileName: req.file.originalname,
                mimeType: req.file.mimetype,
                size: uploadResult.bytes || req.file.size,
                storagePath: uploadResult.public_id,
                publicId: uploadResult.public_id,
                resourceType: uploadResult.resource_type,
                format: uploadResult.format || null,
            });
        } catch (error) {
            console.error('Account Manager Cloudinary upload error:', error);

            return res.status(502).json({
                success: false,
                message: 'فشل رفع الملف إلى خدمة التخزين. حاول مرة أخرى.',
            });
        }
    }
);


// ======================================================
// GET ACTIVE COORDINATORS
// ======================================================
//
// Account Manager may select one active/approved Coordinator
// when creating a project. The list is read-only.
// ======================================================

router.get(
    '/coordinators',
    async (req, res) => {
        try {
            const coordinators = await User.find({
                role: 'coordinator',
                status: { $in: ACTIVE_STATUSES },
            })
                .select('_id name email role status')
                .sort({ name: 1 })
                .lean();

            return res.status(200).json({
                success: true,
                coordinators,
                data: coordinators,
            });
        } catch (error) {
            console.error('Account Manager coordinators error:', error);

            return res.status(500).json({
                success: false,
                message: 'Failed to load Coordinators.',
            });
        }
    }
);


// ======================================================
// GET MY PROJECTS
// ======================================================
//
// Account Manager sees ONLY projects created by them.
// (Managers see ALL projects from /api/manager/projects.)
// ======================================================

router.get(
    '/projects',
    async (req, res) => {
        try {
            const projects =
                await Project.find({
                    createdBy: req.user.mongoId,
                })
                    .populate('assignedCoordinator', 'name email role status')
                    .populate('assignedDesigner', 'name email role')
                    .populate('assignedPresenter', 'name email role')
                    .sort({ createdAt: -1 })
                    .lean();

            return res.status(200).json({
                success: true,
                projects,
                data: projects,
            });
        } catch (error) {
            console.error(
                '❌ Account Manager get projects error:',
                error
            );

            return res.status(500).json({
                success: false,
                message: 'Failed to load your projects.',
            });
        }
    }
);


// ======================================================
// GET MY PROJECT
// ======================================================

router.get(
    '/projects/:projectId',
    async (req, res) => {
        try {
            const { projectId } = req.params;

            if (!isValidObjectId(projectId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid project ID.',
                });
            }

            const project = await populateProject(
                Project.findOne({
                    _id: projectId,

                    // IMPORTANT:
                    // Ownership is enforced on the Backend.
                    createdBy: req.user.mongoId,
                })
            );

            if (!project) {
                return res.status(404).json({
                    success: false,
                    message:
                        'Project not found or you do not have access to it.',
                });
            }

            return res.status(200).json({
                success: true,
                project,
                data: project,
            });
        } catch (error) {
            console.error(
                '❌ Account Manager get project error:',
                error
            );

            return res.status(500).json({
                success: false,
                message: 'Failed to load the project.',
            });
        }
    }
);


// ======================================================
// CREATE PROJECT
// ======================================================
//
// createdBy ALWAYS comes from req.user.mongoId.
// Never from req.body.
//
// The Coordinator may be sent as `assignedCoordinator`
// or `coordinatorId` (both are accepted).
// ======================================================

router.post(
    '/projects',
    async (req, res) => {
        try {
            let projectData;

            try {
                projectData = buildProjectData(req.body);
            } catch (validationError) {
                return res.status(400).json({
                    success: false,
                    message: validationError.message,
                });
            }

            const coordinatorId =
                req.body?.assignedCoordinator ||
                req.body?.coordinatorId;

            if (
                !projectData.projectName ||
                !projectData.projectName.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Project name is required.',
                });
            }

            if (
                !coordinatorId ||
                !isValidObjectId(coordinatorId)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Please select a valid Coordinator.',
                });
            }

            const coordinator = await User.findOne({
                _id: coordinatorId,
                role: 'coordinator',
                status: { $in: ACTIVE_STATUSES },
            }).select('_id name email role status');

            if (!coordinator) {
                return res.status(400).json({
                    success: false,
                    message:
                        'The selected Coordinator is not active or approved.',
                });
            }

            const project = new Project({
                ...projectData,
                createdBy: req.user.mongoId,
                assignedCoordinator: coordinator._id,

                // Account Manager cannot assign designers or presenters.
                assignedDesigner: null,
                assignedDesignerId: '',
                assignedDesignerName: '',
                assignedPresenter: null,
                assignedPresenterId: '',
                assignedPresenterName: '',
                isPresentationApproved: false,
                isDoneAll: false,
                status: 'in-progress',
            });

            await project.save();

            // Notifications must never undo project creation:
            // notifyUsers is expected to handle its own errors,
            // and this try/catch is an extra safety net.
            try {
                const managerIds = await getManagerIds(); // مدراء + أدمن

                // المدراء والأدمن
                await notifyUsers({
                    recipients: managerIds,
                    sender: req.user.mongoId,
                    type: 'project-created',
                    title: 'مشروع جديد',
                    message: `${req.user.name || 'Account Manager'} أنشأ مشروع جديد: ${project.projectName}`,
                    project: project._id,
                });

                // المنسق المسؤول فقط
                await notifyUsers({
                    recipients: [coordinator._id],
                    sender: req.user.mongoId,
                    type: 'project-assigned',
                    title: 'تم إسناد مشروع إليك',
                    message: `${req.user.name || 'Account Manager'} أسند إليك متابعة مشروع "${project.projectName}".`,
                    project: project._id,
                });
            } catch (notificationError) {
                console.error(
                    'Account Manager project notification error:',
                    notificationError.message
                );
            }

            const populatedProject = await populateProject(
                Project.findById(project._id)
            );

            return res.status(201).json({
                success: true,
                message: 'Project created successfully.',
                project: populatedProject,
                data: populatedProject,
            });
        } catch (error) {
            console.error(
                '❌ Account Manager create project error:',
                error
            );

            return res.status(500).json({
                success: false,
                message: 'Failed to create project.',
            });
        }
    }
);


// ======================================================
// UPDATE MY PROJECT
// ======================================================
//
// Account Manager can update ONLY their own projects.
//
// They cannot:
// - Change owner
// - Assign designer
// - Assign presenter
// - Approve presentation
// ======================================================

router.put(
    '/projects/:projectId',
    async (req, res) => {
        try {
            const { projectId } = req.params;

            if (!isValidObjectId(projectId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid project ID.',
                });
            }

            const project = await Project.findOne({
                _id: projectId,
                createdBy: req.user.mongoId,
            });

            if (!project) {
                return res.status(404).json({
                    success: false,
                    message:
                        'Project not found or you do not have access to it.',
                });
            }

            let updateData;

            try {
                updateData = buildProjectData(req.body);
            } catch (validationError) {
                return res.status(400).json({
                    success: false,
                    message: validationError.message,
                });
            }

            // Prevent empty project name
            if (
                updateData.projectName !== undefined &&
                !updateData.projectName.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Project name cannot be empty.',
                });
            }

            if (req.body?.coordinatorNotes !== undefined) {
                updateData.coordinatorNotes =
                    String(req.body.coordinatorNotes);
            }

            Object.assign(project, updateData);

            await project.save();

            // إشعار المنسق والمصممين المعيّنين بتحديث بيانات المشروع
            try {
                await notifyUsers({
                    recipients: [
                        project.assignedCoordinator,
                        project.assignedDesigner,
                        project.assignedPresenter,
                    ],
                    sender: req.user.mongoId,
                    type: 'project-updated',
                    title: 'تم تحديث مشروع',
                    message: `${req.user.name} حدّث بيانات مشروع "${project.projectName}".`,
                    project: project._id,
                });
            } catch (notificationError) {
                console.error(
                    'Account Manager update notification error:',
                    notificationError.message
                );
            }

            const updatedProject = await populateProject(
                Project.findById(project._id)
            );

            return res.status(200).json({
                success: true,
                message: 'Project updated successfully.',
                project: updatedProject,
                data: updatedProject,
            });
        } catch (error) {
            console.error(
                '❌ Account Manager update project error:',
                error
            );

            return res.status(500).json({
                success: false,
                message: 'Failed to update the project.',
            });
        }
    }
);


// ======================================================
// DELETE MY PROJECT
// ======================================================
//
// Account Manager can delete ONLY projects they created.
// ======================================================

router.delete(
    '/projects/:projectId',
    async (req, res) => {
        try {
            const { projectId } = req.params;

            if (!isValidObjectId(projectId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid project ID.',
                });
            }

            const project = await Project.findOneAndDelete({
                _id: projectId,
                createdBy: req.user.mongoId,
            });

            if (!project) {
                return res.status(404).json({
                    success: false,
                    message:
                        'Project not found or you do not have access to it.',
                });
            }

            // Related notifications are intentionally not deleted blindly.

            return res.status(200).json({
                success: true,
                message: 'Project deleted successfully.',
                projectId,
            });
        } catch (error) {
            console.error(
                '❌ Account Manager delete project error:',
                error
            );

            return res.status(500).json({
                success: false,
                message: 'Failed to delete the project.',
            });
        }
    }
);


// ======================================================
// GET PROJECT STATUS
// ======================================================

router.get(
    '/projects/:projectId/status',
    async (req, res) => {
        try {
            const { projectId } = req.params;

            if (!isValidObjectId(projectId)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid project ID.',
                });
            }

            const project = await Project.findOne(
                {
                    _id: projectId,
                    createdBy: req.user.mongoId,
                },
                {
                    status: 1,
                    isDoneAll: 1,
                    isPresentationApproved: 1,
                    renderStatus: 1,
                    deadline: 1,
                }
            ).lean();

            if (!project) {
                return res.status(404).json({
                    success: false,
                    message:
                        'Project not found or you do not have access to it.',
                });
            }

            return res.status(200).json({
                success: true,
                status: project.status,
                isDoneAll: project.isDoneAll,
                isPresentationApproved: project.isPresentationApproved,
                renderStatus: project.renderStatus,
                deadline: project.deadline,
                project,
            });
        } catch (error) {
            console.error(
                '❌ Account Manager project status error:',
                error
            );

            return res.status(500).json({
                success: false,
                message: 'Failed to load project status.',
            });
        }
    }
);


// ======================================================
// STATUS + TEAM ASSIGNMENT (own projects only)
// ======================================================

async function findMyProject(req, res) {
    const { projectId } = req.params;

    if (!isValidObjectId(projectId)) {
        res.status(400).json({ success: false, message: 'Invalid project ID.' });
        return null;
    }

    const project = await Project.findOne({
        _id: projectId,
        createdBy: req.user.mongoId,
    });

    if (!project) {
        res.status(404).json({
            success: false,
            message: 'Project not found or you do not have access to it.',
        });
    }

    return project;
}


async function sendProject(res, projectId) {
    const project = await populateProject(Project.findById(projectId));

    return res.status(200).json({ success: true, project, data: project });
}


// إعادة فتح المشروع فقط. الإنهاء بيتم من /api/workflow عشان يتأكد من الـ Checkpoints
router.put('/projects/:projectId/status', async (req, res) => {
    try {
        if (req.body?.status !== 'in-progress') {
            return res.status(400).json({ success: false, message: 'Invalid project status.' });
        }

        const project = await findMyProject(req, res);
        if (!project) return;

        project.status = 'in-progress';
        await project.save();

        return await sendProject(res, project._id);
    } catch (error) {
        console.error('Account Manager status error:', error);
        return res.status(500).json({ success: false, message: 'Failed to update project status.' });
    }
});


router.get('/designers', async (req, res) => {
    try {
        const designers = await User.find({
            role: 'designer',
            status: { $in: ACTIVE_STATUSES },
        })
            .select('_id name email role status')
            .sort({ name: 1 })
            .lean();

        return res.status(200).json({ success: true, designers, data: designers });
    } catch (error) {
        console.error('Account Manager designers error:', error);
        return res.status(500).json({ success: false, message: 'Failed to load designers.' });
    }
});


// field: assignedDesigner أو assignedPresenter
function assignRoute(field, type, title, label) {
    return async (req, res) => {
        try {
            const { designerId } = req.body || {};

            if (!isValidObjectId(designerId)) {
                return res.status(400).json({ success: false, message: 'Invalid designer ID.' });
            }

            const project = await findMyProject(req, res);
            if (!project) return;

            const designer = await User.findOne({
                _id: designerId,
                role: 'designer',
                status: { $in: ACTIVE_STATUSES },
            }).select('_id name');

            if (!designer) {
                return res.status(404).json({ success: false, message: 'Active designer not found.' });
            }

            project[field] = designer._id;
            project[`${field}Id`] = String(designer._id);
            project[`${field}Name`] = designer.name;
            await project.save();

            await notifyUsers({
                recipients: [designer._id],
                sender: req.user.mongoId,
                type,
                title,
                message: `تم تعيينك للعمل على ${label} "${project.projectName}".`,
                project: project._id,
            });

            return await sendProject(res, project._id);
        } catch (error) {
            console.error('Account Manager assign error:', error);
            return res.status(500).json({ success: false, message: 'Failed to assign designer.' });
        }
    };
}


function removeRoute(field) {
    return async (req, res) => {
        try {
            const project = await findMyProject(req, res);
            if (!project) return;

            project[field] = null;
            project[`${field}Id`] = '';
            project[`${field}Name`] = '';
            await project.save();

            return await sendProject(res, project._id);
        } catch (error) {
            console.error('Account Manager remove error:', error);
            return res.status(500).json({ success: false, message: 'Failed to remove designer.' });
        }
    };
}


router.put('/projects/:projectId/assign-designer',
    assignRoute('assignedDesigner', 'project-assigned', 'تم تعيين مشروع جديد لك', 'مشروع'));

router.put('/projects/:projectId/remove-designer',
    removeRoute('assignedDesigner'));

router.put('/projects/:projectId/assign-presenter',
    assignRoute('assignedPresenter', 'presentation-assigned', 'تم تعيين Presentation جديدة لك', 'Presentation الخاصة بمشروع'));

router.put('/projects/:projectId/remove-presenter',
    removeRoute('assignedPresenter'));


// ======================================================
// Dashboard
// ======================================================

router.get(
    '/dashboard',
    async (req, res) => {
        try {
            const projects = await Project.find(
                {
                    createdBy: req.user.mongoId,
                },
                {
                    status: 1,
                    deadline: 1,
                }
            ).lean();

            const now = new Date();

            const isCompleted = (project) =>
                ['completed', 'complete', 'done'].includes(project.status);

            const total = projects.length;

            const completed = projects.filter(isCompleted).length;

            const active = total - completed;

            const withDeadline = projects.filter((project) =>
                Boolean(project.deadline)
            ).length;

            const overdue = projects.filter(
                (project) =>
                    project.deadline &&
                    new Date(project.deadline) < now &&
                    !isCompleted(project)
            ).length;

            return res.status(200).json({
                success: true,

                stats: {
                    total,
                    completed,
                    active,
                    inProgress: active,
                    withDeadline,
                    overdue,
                },
            });
        } catch (error) {
            console.error(
                '❌ Account Manager dashboard error:',
                error
            );

            return res.status(500).json({
                success: false,
                message: 'Failed to load dashboard data.',
            });
        }
    }
);


module.exports = router;