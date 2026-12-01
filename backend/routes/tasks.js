// backend/routes/tasks.js
// ------------------------------------------------------------
// 1) أضف الـ import ده فوق مع باقي الـ models:
//
//    const Project = require('../models/Project');
//
// 2) استبدل الراوت القديم POST /create بالكود ده بالكامل.
// ------------------------------------------------------------

// ============================================================
// 1. CREATE TASK
// ============================================================
//
// POST /api/tasks/create
//
// Allowed: admin / manager / coordinator
//
// Rules:
// - createdBy يتحدد من req.user فقط (مش من الفرونت).
// - projectId إلزامي (Task schema بيطلبه).
// - المصمم لازم يكون Main Designer أو Presenter في نفس المشروع،
//   لأن designer.js بيعرض للمصمم المهام اللي مشروعها متعيّن له بس.
//
// ============================================================

router.post(
    '/create',
    authenticateUser,
    requireCoordinator,
    async (req, res) => {
        try {
            const {
                title,
                description,
                assignedTo,
                projectId,
                deadline,
                fileName,
                fileLink,
                notes
            } = req.body;

            // --------------------------------------------------------
            // Validate title
            // --------------------------------------------------------

            if (typeof title !== 'string' || !title.trim()) {
                return res.status(400).json({
                    success: false,
                    message: 'عنوان المهمة مطلوب.'
                });
            }

            if (title.trim().length > 300) {
                return res.status(400).json({
                    success: false,
                    message: 'عنوان المهمة طويل جدًا (الحد الأقصى 300 حرف).'
                });
            }

            // --------------------------------------------------------
            // Validate project
            // --------------------------------------------------------

            if (!projectId) {
                return res.status(400).json({
                    success: false,
                    message: 'يجب تحديد المشروع المرتبط بالمهمة.'
                });
            }

            if (!isValidObjectId(projectId)) {
                return res.status(400).json({
                    success: false,
                    message: 'معرف المشروع غير صالح.'
                });
            }

            // --------------------------------------------------------
            // Validate assigned user id
            // --------------------------------------------------------

            if (!assignedTo) {
                return res.status(400).json({
                    success: false,
                    message: 'يجب تحديد الشخص المسؤول عن المهمة.'
                });
            }

            if (!isValidObjectId(assignedTo)) {
                return res.status(400).json({
                    success: false,
                    message: 'معرف المستخدم المسؤول عن المهمة غير صالح.'
                });
            }

            // --------------------------------------------------------
            // Validate deadline
            // --------------------------------------------------------

            let parsedDeadline = null;

            if (deadline !== undefined && deadline !== null && deadline !== '') {
                parsedDeadline = new Date(deadline);

                if (Number.isNaN(parsedDeadline.getTime())) {
                    return res.status(400).json({
                        success: false,
                        message: 'تاريخ التسليم غير صالح.'
                    });
                }
            }

            // --------------------------------------------------------
            // Current authenticated user
            // --------------------------------------------------------

            const currentUser = await getCurrentUser(req);

            if (!currentUser) {
                return res.status(401).json({
                    success: false,
                    message: 'لم يتم التعرف على المستخدم الحالي.'
                });
            }

            // --------------------------------------------------------
            // Project must exist
            // --------------------------------------------------------

            const project = await Project.findById(projectId).select(
                'projectName assignedDesigner assignedPresenter'
            );

            if (!project) {
                return res.status(404).json({
                    success: false,
                    message: 'المشروع غير موجود.'
                });
            }

            // --------------------------------------------------------
            // Assigned user must be an active designer
            // --------------------------------------------------------

            const assignedUser = await User.findOne({
                _id: assignedTo,
                role: 'designer',
                status: { $in: ACTIVE_STATUSES }
            });

            if (!assignedUser) {
                return res.status(404).json({
                    success: false,
                    message: 'المصمم غير موجود أو غير نشط.'
                });
            }

            // --------------------------------------------------------
            // Designer must be assigned to this project
            // --------------------------------------------------------

            const assignedUserId = assignedUser._id.toString();

            const isProjectDesigner =
                project.assignedDesigner?.toString() === assignedUserId ||
                project.assignedPresenter?.toString() === assignedUserId;

            if (!isProjectDesigner) {
                return res.status(400).json({
                    success: false,
                    message:
                        'هذا المصمم غير معيّن على المشروع. عيّنه كمصمم رئيسي أو مصمم Presentation أولًا.'
                });
            }

            // --------------------------------------------------------
            // Create task
            // --------------------------------------------------------

            const newTask = new Task({
                title: title.trim(),
                description:
                    typeof description === 'string' ? description : '',
                projectId: project._id,
                createdBy: currentUser._id,
                assignedTo: assignedUser._id,
                deadline: parsedDeadline,
                fileName:
                    typeof fileName === 'string' ? fileName : '',
                fileLink:
                    typeof fileLink === 'string' ? fileLink : '',
                notes:
                    typeof notes === 'string' ? notes : ''
            });

            await newTask.save();

            // --------------------------------------------------------
            // Notify assigned designer
            // --------------------------------------------------------

            try {
                await Notification.create({
                    recipient: assignedUser._id,
                    sender: currentUser._id,
                    type: 'task-assigned',
                    title: 'تم إسناد مهمة جديدة',
                    message:
                        `تم إسناد مهمة جديدة لك: ${newTask.title} (مشروع "${project.projectName}")`,
                    task: newTask._id,
                    project: project._id,
                    link: `/designer/projects/${project._id}`,
                    isRead: false
                });
            } catch (notificationError) {
                console.error(
                    'Task notification error:',
                    notificationError
                );
            }

            // --------------------------------------------------------
            // Return task
            // --------------------------------------------------------

            const populatedTask = await Task.findById(newTask._id)
                .populate('projectId', 'projectName status deadline')
                .populate('createdBy', 'name email role')
                .populate('assignedTo', 'name email role');

            return res.status(201).json({
                success: true,
                message: 'تم إسناد المهمة بنجاح!',
                task: populatedTask,
                data: populatedTask
            });
        } catch (err) {
            console.error('Create task error:', err);

            return res.status(500).json({
                success: false,
                message: 'حدث خطأ أثناء إنشاء المهمة.',
                error: err.message
            });
        }
    }
);