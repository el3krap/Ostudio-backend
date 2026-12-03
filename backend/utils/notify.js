const Notification = require('../models/Notification');
const User = require('../models/User');

const ROLE_BASE = {
    admin: '/admin/projects',
    manager: '/manager/projects',
    account_manager: '/account-manager/projects',
    coordinator: '/coordinator/projects',
    designer: '/designer/projects',
};

const ACTIVE = ['active', 'approved'];

const idOf = (v) => (v && (v._id || v)) ? String(v._id || v) : null;

// يبعت إشعار لعدة مستلمين: بيشيل التكرار، وبيستبعد الفاعل،
// وبيبني الـ link حسب دور كل مستلم. عمره ما بيرمي error.
async function notifyUsers({ recipients, sender, type, title, message, project }) {
    try {
        const senderId = idOf(sender);

        const ids = [...new Set(
            (recipients || []).map(idOf).filter(Boolean)
        )].filter((id) => id !== senderId);

        if (!ids.length) return;

        const users = await User.find({ _id: { $in: ids } }).select('_id role');

        const projectId = idOf(project);

        await Notification.insertMany(users.map((u) => ({
            recipient: u._id,
            sender: senderId,
            type,
            title,
            message,
            project: projectId,
            link: ROLE_BASE[u.role] && projectId
                ? `${ROLE_BASE[u.role]}/${projectId}`
                : '',
            isRead: false,
        })));
    } catch (err) {
        console.error('notifyUsers error:', err);
    }
}

// المدراء والأدمن النشطين
async function getManagerIds() {
    const list = await User.find({
        role: { $in: ['manager', 'admin'] },
        status: { $in: ACTIVE },
    }).select('_id');

    return list.map((u) => u._id);
}

// المنسقين النشطين
async function getCoordinatorIds() {
    const list = await User.find({
        role: 'coordinator',
        status: { $in: ACTIVE },
    }).select('_id');

    return list.map((u) => u._id);
}

// منشئ المشروع + المنسق المسؤول (لو متحدد)
function getOwners(project) {
    return [project.createdBy, project.assignedCoordinator].filter(Boolean);
}

module.exports = { notifyUsers, getManagerIds, getCoordinatorIds, getOwners };