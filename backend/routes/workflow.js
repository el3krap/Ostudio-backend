const express = require('express');
const mongoose = require('mongoose');

const Project = require('../models/Project');
const {
    authenticateUser,
    requireRoles,
} = require('../middleware/authMiddleware');
const { notifyUsers, getManagerIds } = require('../utils/notify');

const router = express.Router();

router.use(
    authenticateUser,
    requireRoles('admin', 'manager', 'account_manager', 'coordinator')
);

const isApproved = (c) =>
    c.reviewStatus === 'approved' || c.status === 'approved';

// بيرجّع المشروع مع أسماء المصممين والمنسق (populate) عشان الواجهة تعرضهم
const loadPopulated = (id) =>
    Project.findById(id)
        .populate('createdBy', 'name email role')
        .populate('assignedDesigner', 'name email role')
        .populate('assignedPresenter', 'name email role')
        .populate('assignedCoordinator', 'name email role');

// بيدوّر على الـ checkpoint جوه المشروع
const findCheckpoint = (project, checkpointId) =>
    project.checkpoints.id(checkpointId) ||
    project.checkpoints.find((c) => String(c.id || '') === String(checkpointId));

// المنسق المسؤول أو منشئ المشروع أو الأدمن أو المدير
router.param('projectId', async (req, res, next, projectId) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(projectId)) {
            return res.status(400).json({ success: false, message: 'Invalid project ID.' });
        }

        const project = await Project.findById(projectId);

        if (!project) {
            return res.status(404).json({ success: false, message: 'Project not found.' });
        }

        const me = String(req.user.mongoId);

        const allowed =
            req.user.role === 'admin' ||
            req.user.role === 'manager' ||
            String(project.createdBy || '') === me ||
            String(project.assignedCoordinator || '') === me;

        if (!allowed) {
            return res.status(403).json({
                success: false,
                message: 'Only the project creator or its coordinator can do this.',
            });
        }

        req.project = project;
        return next();
    } catch (error) {
        console.error('Workflow authorization error:', error);
        return res.status(500).json({ success: false, message: 'Authorization failed.' });
    }
});


// ------------------------------------------------------
// إضافة Checkpoint جديدة
// POST /api/workflow/projects/:projectId/checkpoints
// body: { title, description }
// ------------------------------------------------------
router.post('/projects/:projectId/checkpoints', async (req, res) => {
    try {
        const project = req.project;
        const { title, description = '' } = req.body || {};

        if (typeof title !== 'string' || !title.trim()) {
            return res.status(400).json({ success: false, message: 'Checkpoint title is required.' });
        }

        if (project.isDoneAll) {
            return res.status(409).json({ success: false, message: 'Checkpoints are locked after rendering starts.' });
        }

        project.checkpoints.push({
            title: title.trim(),
            note: String(description).trim(),
            status: 'pending',
            reviewStatus: 'pending',
            isCompleted: false,
            fileHistory: [],
            reviewHistory: [],
        });

        await project.save();

        const checkpoint = project.checkpoints[project.checkpoints.length - 1];

        await notifyUsers({
            recipients: [project.assignedDesigner],
            sender: req.user.mongoId,
            type: 'checkpoint-created',
            title: 'تمت إضافة Checkpoint جديدة',
            message: `${req.user.name} أضاف المرحلة "${checkpoint.title}" إلى مشروع "${project.projectName}".`,
            project: project._id,
        });

        return res.status(201).json({
            success: true,
            checkpoint,
            project: await loadPopulated(project._id),
        });
    } catch (error) {
        console.error('Workflow create checkpoint error:', error);
        return res.status(500).json({ success: false, message: 'Failed to create checkpoint.' });
    }
});


// ------------------------------------------------------
// تعديل اسم Checkpoint
// PUT /api/workflow/projects/:projectId/checkpoints/:checkpointId
// body: { title }
// ------------------------------------------------------
router.put('/projects/:projectId/checkpoints/:checkpointId', async (req, res) => {
    try {
        const project = req.project;
        const { title } = req.body || {};

        if (project.isDoneAll) {
            return res.status(409).json({ success: false, message: 'Checkpoints are locked after rendering starts.' });
        }

        if (typeof title !== 'string' || !title.trim()) {
            return res.status(400).json({ success: false, message: 'Checkpoint title is required.' });
        }

        const checkpoint = findCheckpoint(project, req.params.checkpointId);

        if (!checkpoint) {
            return res.status(404).json({ success: false, message: 'Checkpoint not found.' });
        }

        checkpoint.title = title.trim();

        await project.save();

        return res.status(200).json({
            success: true,
            checkpoint,
            project: await loadPopulated(project._id),
        });
    } catch (error) {
        console.error('Workflow update checkpoint error:', error);
        return res.status(500).json({ success: false, message: 'Failed to update checkpoint.' });
    }
});


// ------------------------------------------------------
// حذف Checkpoint نهائيًا
// DELETE /api/workflow/projects/:projectId/checkpoints/:checkpointId
// ------------------------------------------------------
router.delete('/projects/:projectId/checkpoints/:checkpointId', async (req, res) => {
    try {
        const project = req.project;

        if (project.isDoneAll) {
            return res.status(409).json({ success: false, message: 'Checkpoints are locked after rendering starts.' });
        }

        const checkpoint = findCheckpoint(project, req.params.checkpointId);

        if (!checkpoint) {
            return res.status(404).json({ success: false, message: 'Checkpoint not found.' });
        }

        project.checkpoints.pull(checkpoint._id);

        await project.save();

        return res.status(200).json({
            success: true,
            project: await loadPopulated(project._id),
        });
    } catch (error) {
        console.error('Workflow delete checkpoint error:', error);
        return res.status(500).json({ success: false, message: 'Failed to delete checkpoint.' });
    }
});


// ------------------------------------------------------
// Done / Edit على checkpoint
// PUT /api/workflow/projects/:projectId/checkpoints/:checkpointId/review
// body: { action: 'approve' | 'request_revision', revisionNote }
// ------------------------------------------------------
router.put('/projects/:projectId/checkpoints/:checkpointId/review', async (req, res) => {
    try {
        const project = req.project;
        const { action, revisionNote = '' } = req.body || {};

        if (project.isDoneAll) {
            return res.status(409).json({ success: false, message: 'Checkpoints are locked after rendering starts.' });
        }

        if (!['approve', 'request_revision'].includes(action)) {
            return res.status(400).json({ success: false, message: 'Action must be approve or request_revision.' });
        }

        const checkpoint = findCheckpoint(project, req.params.checkpointId);

        if (!checkpoint) {
            return res.status(404).json({ success: false, message: 'Checkpoint not found.' });
        }

        if (!(checkpoint.fileUrl || checkpoint.imageLink)) {
            return res.status(409).json({ success: false, message: 'There is no submitted file to review.' });
        }

        const note = String(revisionNote).trim();

        if (action === 'request_revision' && !note) {
            return res.status(400).json({ success: false, message: 'Revision instructions are required.' });
        }

        const now = new Date();

        checkpoint.reviewHistory = checkpoint.reviewHistory || [];
        checkpoint.reviewHistory.push({
            action,
            note: action === 'request_revision' ? note : '',
            reviewedBy: req.user.mongoId,
            reviewedAt: now,
        });
        checkpoint.reviewedBy = req.user.mongoId;
        checkpoint.reviewedAt = now;

        if (action === 'approve') {
            checkpoint.reviewStatus = 'approved';
            checkpoint.status = 'approved';
            checkpoint.isCompleted = true;
            checkpoint.revisionNote = '';
        } else {
            checkpoint.reviewStatus = 'revision_requested';
            checkpoint.status = 'revision_requested';
            checkpoint.isCompleted = false;
            checkpoint.revisionNote = note;
        }

        await project.save();

        await notifyUsers({
            recipients: [project.assignedDesigner],
            sender: req.user.mongoId,
            type: action === 'approve' ? 'checkpoint-approved' : 'checkpoint-revision-requested',
            title: action === 'approve' ? 'تم اعتماد Checkpoint' : 'مطلوب تعديل Checkpoint',
            message: action === 'approve'
                ? `${req.user.name} اعتمد المرحلة "${checkpoint.title}" في مشروع "${project.projectName}".`
                : `${req.user.name} طلب تعديل المرحلة "${checkpoint.title}" في مشروع "${project.projectName}": ${note}`,
            project: project._id,
        });

        const populatedProject = await loadPopulated(project._id);

        return res.status(200).json({
            success: true,
            checkpoint,
            checkpoints: project.checkpoints,
            project: populatedProject,
        });
    } catch (error) {
        console.error('Workflow review error:', error);
        return res.status(500).json({ success: false, message: 'Failed to review checkpoint.' });
    }
});


// ------------------------------------------------------
// Start Render
// PUT /api/workflow/projects/:projectId/start-render
// ------------------------------------------------------
router.put('/projects/:projectId/start-render', async (req, res) => {
    try {
        const project = req.project;
        const checkpoints = project.checkpoints || [];

        if (!checkpoints.length) {
            return res.status(400).json({ success: false, message: 'Add at least one checkpoint first.' });
        }

        if (!checkpoints.every(isApproved)) {
            return res.status(409).json({ success: false, message: 'All checkpoints must be approved before starting render.' });
        }

        project.isDoneAll = true;
        await project.save();

        await notifyUsers({
            recipients: [project.assignedDesigner],
            sender: req.user.mongoId,
            type: 'rendering-unlocked',
            title: 'ابدأ مرحلة الـ Render',
            message: `${req.user.name} بدأ مرحلة الـ Render في مشروع "${project.projectName}". ارفع ملف الـ Render.`,
            project: project._id,
        });

        return res.status(200).json({
            success: true,
            isDoneAll: true,
            project: await loadPopulated(project._id),
        });
    } catch (error) {
        console.error('Workflow start render error:', error);
        return res.status(500).json({ success: false, message: 'Failed to start render.' });
    }
});


// ------------------------------------------------------
// Finished
// PUT /api/workflow/projects/:projectId/finish
// ------------------------------------------------------
router.put('/projects/:projectId/finish', async (req, res) => {
    try {
        const project = req.project;

        if (project.status === 'completed') {
            return res.status(409).json({ success: false, message: 'Project is already finished.' });
        }

        const checkpoints = project.checkpoints || [];

        if (!checkpoints.length || !checkpoints.every(isApproved)) {
            return res.status(409).json({ success: false, message: 'All checkpoints must be approved before finishing.' });
        }

        project.status = 'completed';
        project.isDoneAll = true;
        project.completedAt = new Date();
        project.completedBy = req.user.mongoId;

        await project.save();

        const managerIds = await getManagerIds();

        await notifyUsers({
            recipients: [
                project.createdBy,
                project.assignedCoordinator,
                project.assignedDesigner,
                project.assignedPresenter,
                ...managerIds,
            ],
            sender: req.user.mongoId,
            type: 'project-completed',
            title: 'تم الانتهاء من المشروع',
            message: `${req.user.name} أنهى مشروع "${project.projectName}".`,
            project: project._id,
        });

        return res.status(200).json({
            success: true,
            project: await loadPopulated(project._id),
        });
    } catch (error) {
        console.error('Workflow finish error:', error);
        return res.status(500).json({ success: false, message: 'Failed to finish project.' });
    }
});

module.exports = router;