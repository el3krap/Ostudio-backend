// backend/routes/admin.js

const express = require('express');
const mongoose = require('mongoose');

const router = express.Router();

const {
    firebaseAdminAuth,
    firebaseAdminDb,
    FieldValue,
} = require('../config/firebaseAdmin');
const User = require('../models/User');
const Project = require('../models/Project');
const Notification = require('../models/Notification');

const {
    authenticateUser,
    requireAdmin,
} = require('../middleware/authMiddleware');


// ======================================================
// Middleware
// ======================================================

router.use(
    authenticateUser,
    requireAdmin
);


// ======================================================
// Helpers
// ======================================================

function isValidObjectId(id) {
    return mongoose.Types.ObjectId.isValid(id);
}


function getId(value) {
    if (!value) return null;

    return (
        value._id ||
        value.id ||
        value.mongoId ||
        null
    );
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


// يقبل MongoDB _id أو Firebase UID.
// صفحة المستخدمين بتجيب القائمة من Firestore، فالـ ID اللي بيوصل
// للـ API هو الـ Firebase UID.
async function findUserByAnyId(id) {
    const value = String(id || '').trim();

    if (!value) return null;

    if (isValidObjectId(value)) {
        const byId = await User.findById(value);

        if (byId) return byId;
    }

    return User.findOne({ firebaseUid: value });
}


// هل المستخدم المطلوب هو الأدمن الحالي نفسه؟
function isSelf(req, user) {
    if (String(user._id) === String(req.user.mongoId)) {
        return true;
    }

    return Boolean(
        user.firebaseUid &&
        req.user.firebaseUid &&
        user.firebaseUid === req.user.firebaseUid
    );
}


// بيحدّث حالة الحساب في Firestore (المصدر اللي بتقرا منه صفحة المستخدمين).
// فشل المزامنة بيتسجّل في اللوج ومبيلغيش تحديث MongoDB.
async function syncFirestoreStatus(user, status) {
    if (!user.firebaseUid) return;

    try {
        await firebaseAdminDb
            .collection('users')
            .doc(user.firebaseUid)
            .set(
                {
                    status,
                    updatedAt: FieldValue.serverTimestamp(),
                },
                { merge: true }
            );
    } catch (error) {
        console.error(
            'Firestore status sync error:',
            error.message
        );
    }
}


function buildUserUpdate(body = {}) {
    const data = {};

    if (body.name !== undefined) {
        data.name = String(body.name).trim();
    }

    if (body.email !== undefined) {
        data.email =
            String(body.email)
                .trim()
                .toLowerCase();
    }

    if (body.status !== undefined) {
        const allowedStatuses = [
            'pending',
            'active',
            'approved',
        ];

        if (
            allowedStatuses.includes(
                body.status
            )
        ) {
            data.status = body.status;
        }
    }

    return data;
}


function buildProjectUpdate(body = {}) {
    const data = {};

    const stringFields = [
        'projectName',
        'brief',
        'briefName',
        'managerNotes',
        'description',
        'renderFileLink',
        'renderFileName',
        'renderStatus',
        'presentationFileLink',
        'presentationFileName',
        'presenterNote',
        'coordinatorNotes',
    ];

    stringFields.forEach((field) => {
        if (body[field] !== undefined) {
            data[field] =
                String(body[field]);
        }
    });


    if (body.startDate !== undefined) {
        data.startDate =
            normalizeDate(body.startDate);
    }


    if (body.deadline !== undefined) {
        data.deadline =
            normalizeDate(body.deadline);
    }


    if (Array.isArray(body.checkpoints)) {
        data.checkpoints =
            body.checkpoints.map(
                (checkpoint) => ({
                    id:
                        checkpoint.id ||
                        null,

                    title:
                        checkpoint.title ||
                        '',

                    isCompleted:
                        Boolean(
                            checkpoint.isCompleted
                        ),

                    imageLink:
                        checkpoint.imageLink ||
                        '',

                    fileUrl:
                        checkpoint.fileUrl ||
                        '',

                    fileName:
                        checkpoint.fileName ||
                        '',

                    note:
                        checkpoint.note ||
                        '',
                })
            );
    }


    if (body.isDoneAll !== undefined) {
        data.isDoneAll =
            Boolean(body.isDoneAll);
    }


    if (
        body.isPresentationApproved !==
        undefined
    ) {
        data.isPresentationApproved =
            Boolean(
                body.isPresentationApproved
            );
    }


    if (body.status !== undefined) {
        const allowedStatuses = [
            'in-progress',
            'completed',
        ];

        if (
            allowedStatuses.includes(
                body.status
            )
        ) {
            data.status = body.status;
        }
    }


    return data;
}


// ======================================================
// USERS
// ======================================================


// ======================================================
// GET ALL USERS
// ======================================================

router.get(
    '/users',
    async (req, res) => {
        try {

            const filter = {};

            if (req.query.role) {
                filter.role =
                    req.query.role;
            }


            if (req.query.status) {
                filter.status =
                    req.query.status;
            }


            const users =
                await User.find(filter)
                    .select('-password')
                    .sort({
                        createdAt: -1,
                    })
                    .lean();


            return res.status(200).json({
                success: true,
                users,
                data: users,
            });

        } catch (error) {

            console.error(
                '❌ Admin get users error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to load users.',
            });
        }
    }
);


// ======================================================
// GET PENDING USERS
// ======================================================

router.get(
    '/users/pending',
    async (req, res) => {
        try {

            const users =
                await User.find({
                    status: 'pending',
                })
                    .select('-password')
                    .sort({
                        createdAt: -1,
                    })
                    .lean();


            return res.status(200).json({
                success: true,
                users,
                data: users,
            });

        } catch (error) {

            console.error(
                '❌ Admin get pending users error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to load pending users.',
            });
        }
    }
);


// ======================================================
// GET SINGLE USER
// ======================================================

router.get(
    '/users/:id',
    async (req, res) => {
        try {

            const {
                id,
            } = req.params;


            const found =
                await findUserByAnyId(id);


            if (!found) {
                return res.status(404).json({
                    success: false,
                    message:
                        'User not found.',
                });
            }


            const user =
                await User.findById(found._id)
                    .select('-password');


            return res.status(200).json({
                success: true,
                user,
                data: user,
            });

        } catch (error) {

            console.error(
                '❌ Admin get user error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to load user.',
            });
        }
    }
);


// ======================================================
// APPROVE USER
// ======================================================

router.put(
    '/users/:id/approve',
    async (req, res) => {
        try {
            const { id } = req.params;

            if (!id || !String(id).trim()) {
                return res.status(400).json({
                    success: false,
                    message: 'User ID or Firebase UID is required.',
                });
            }

            const {
                firebaseAdminDb,
                FieldValue,
            } = require('../config/firebaseAdmin');

            let user = null;
            let firebaseUid = null;

            // 1. Resolve MongoDB ObjectId or Firebase UID.
            if (mongoose.Types.ObjectId.isValid(id)) {
                user = await User.findById(id);
            }

            if (user) {
                firebaseUid = user.firebaseUid || null;
            } else {
                firebaseUid = id;

                user = await User.findOne({
                    firebaseUid,
                });
            }

            // 2. Load the signup request from Firestore.
            let signupRequestRef = null;
            let signupRequestData = null;

            if (firebaseUid) {
                signupRequestRef = firebaseAdminDb
                    .collection('signupRequests')
                    .doc(firebaseUid);

                const requestSnapshot =
                    await signupRequestRef.get();

                if (requestSnapshot.exists) {
                    signupRequestData = requestSnapshot.data();
                }
            }

            // 3. Resolve account details.
            if (!user && !signupRequestData) {
                return res.status(404).json({
                    success: false,
                    message:
                        'No matching MongoDB user or Firebase signup request was found.',
                });
            }

            const email = String(
                signupRequestData?.email || user?.email || ''
            ).trim().toLowerCase();

            const name = String(
                signupRequestData?.name ||
                signupRequestData?.displayName ||
                user?.name ||
                email.split('@')[0] ||
                'User'
            ).trim();

            const allowedRoles = [
                'manager',
                'account_manager',
                'coordinator',
                'designer',
            ];

            const role = String(
                signupRequestData?.role || user?.role || ''
            ).trim();

            if (!email || !allowedRoles.includes(role)) {
                return res.status(400).json({
                    success: false,
                    message:
                        'The signup request has an invalid email or role.',
                });
            }

            if (
                signupRequestData?.status &&
                signupRequestData.status !== 'pending' &&
                !['active', 'approved'].includes(
                    signupRequestData.status
                )
            ) {
                return res.status(409).json({
                    success: false,
                    message:
                        'This signup request cannot be approved in its current state.',
                });
            }

            // 4. Find the MongoDB identity bridge by email if needed.
            if (!user) {
                user = await User.findOne({ email });
            }

            // 5. Create or update the MongoDB identity bridge.
            if (user) {
                if (
                    user.firebaseUid &&
                    firebaseUid &&
                    user.firebaseUid !== firebaseUid
                ) {
                    return res.status(409).json({
                        success: false,
                        message:
                            'This email is linked to another Firebase account.',
                    });
                }

                user.name = name;
                user.email = email;
                user.role = role;
                user.status = 'active';

                if (firebaseUid) {
                    user.firebaseUid = firebaseUid;
                }

                await user.save();
            } else {
                user = await User.create({
                    name,
                    email,
                    role,
                    status: 'active',
                    firebaseUid,
                });
            }

            // 6. Update the authoritative Firestore account.
            if (firebaseUid) {
                await firebaseAdminDb
                    .collection('users')
                    .doc(firebaseUid)
                    .set(
                        {
                            uid: firebaseUid,
                            name,
                            email,
                            role,
                            status: 'active',
                            updatedAt:
                                FieldValue.serverTimestamp(),
                        },
                        { merge: true }
                    );

                if (signupRequestRef && signupRequestData) {
                    await signupRequestRef.set(
                        {
                            status: 'approved',
                            approvedAt:
                                FieldValue.serverTimestamp(),
                            approvedBy:
                                req.user?.firebaseUid ||
                                String(req.user?.mongoId || ''),
                        },
                        { merge: true }
                    );
                }
            }

            // 7. Preserve the existing MongoDB notification.
            try {
                await Notification.create({
                    recipient: user._id,
                    sender: req.user.mongoId,
                    type: 'account-approved',
                    title: 'تمت الموافقة على الحساب',
                    message:
                        'تمت الموافقة على طلب حسابك ويمكنك الآن تسجيل الدخول.',
                    link: '/login',
                    isRead: false,
                });
            } catch (notificationError) {
                console.error(
                    'Account approval notification error:',
                    notificationError.message
                );
            }

            // 8. Return the safe MongoDB user.
            const safeUser = await User.findById(user._id)
                .select('-password')
                .lean();

            return res.status(200).json({
                success: true,
                message: 'User approved successfully.',
                user: safeUser,
                data: safeUser,
            });
        } catch (error) {
            console.error(
                'Admin approve user error:',
                error
            );

            if (error.code === 11000) {
                return res.status(409).json({
                    success: false,
                    message:
                        'A user with this email or Firebase UID already exists.',
                });
            }

            return res.status(500).json({
                success: false,
                message: 'Failed to approve user.',
                error:
                    process.env.NODE_ENV === 'development'
                        ? error.message
                        : undefined,
            });
        }
    }
);


// ======================================================
// REJECT USER
// ======================================================
//
// User.status does not contain "rejected".
// Therefore rejection is implemented by removing the
// pending MongoDB account.
//
// Firebase account is intentionally NOT deleted here
// because deleting it requires Firebase Admin deletion
// and should be handled explicitly if desired.
// ======================================================

router.put(
    '/users/:id/reject',
    async (req, res) => {
        try {

            const {
                id,
            } = req.params;


            const user =
                await findUserByAnyId(id);


            if (!user) {
                return res.status(404).json({
                    success: false,
                    message:
                        'User not found.',
                });
            }


            if (
                user.status !==
                'pending'
            ) {
                return res.status(400).json({
                    success: false,
                    message:
                        'Only pending accounts can be rejected.',
                });
            }


            await User.findByIdAndDelete(user._id);


            return res.status(200).json({
                success: true,
                message:
                    'User request rejected successfully.',
                userId: String(user._id),
            });

        } catch (error) {

            console.error(
                '❌ Admin reject user error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to reject user request.',
            });
        }
    }
);


// ======================================================
// UPDATE USER
// ======================================================

router.put(
    '/users/:id',
    async (req, res) => {
        try {

            const {
                id,
            } = req.params;


            const user =
                await findUserByAnyId(id);


            if (!user) {
                return res.status(404).json({
                    success: false,
                    message:
                        'User not found.',
                });
            }


            const updateData =
                buildUserUpdate(
                    req.body
                );


            Object.assign(
                user,
                updateData
            );


            await user.save();


            const safeUser =
                await User.findById(user._id)
                    .select('-password');


            return res.status(200).json({
                success: true,
                message:
                    'User updated successfully.',
                user:
                    safeUser,
                data:
                    safeUser,
            });

        } catch (error) {

            console.error(
                '❌ Admin update user error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to update user.',
            });
        }
    }
);


// ======================================================
// UPDATE USER ROLE
// ======================================================

router.put(
    '/users/:id/role',
    async (req, res) => {
        try {

            const {
                id,
            } = req.params;


            const {
                role,
            } = req.body;


            const allowedRoles = [
                'admin',
                'manager',
                'account_manager',
                'coordinator',
                'designer',
            ];


            if (
                !allowedRoles.includes(
                    role
                )
            ) {
                return res.status(400).json({
                    success: false,
                    message:
                        'Invalid user role.',
                });
            }


            const user =
                await findUserByAnyId(id);


            if (!user) {
                return res.status(404).json({
                    success: false,
                    message:
                        'User not found.',
                });
            }


            user.role = role;

            await user.save();


            const safeUser =
                await User.findById(user._id)
                    .select('-password');


            return res.status(200).json({
                success: true,
                message:
                    'User role updated successfully.',
                user:
                    safeUser,
                data:
                    safeUser,
            });

        } catch (error) {

            console.error(
                '❌ Admin update role error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to update user role.',
            });
        }
    }
);


// ======================================================
// ACTIVATE USER
// ======================================================

router.put(
    '/users/:id/activate',
    async (req, res) => {
        try {

            const {
                id,
            } = req.params;


            const user =
                await findUserByAnyId(id);


            if (!user) {
                return res.status(404).json({
                    success: false,
                    message:
                        'User not found.',
                });
            }


            user.status = 'active';

            await user.save();

            await syncFirestoreStatus(
                user,
                'active'
            );


            const safeUser =
                await User.findById(user._id)
                    .select('-password');


            return res.status(200).json({
                success: true,
                message:
                    'User activated successfully.',
                user:
                    safeUser,
                data:
                    safeUser,
            });

        } catch (error) {

            console.error(
                '❌ Admin activate user error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to activate user.',
            });
        }
    }
);


// ======================================================
// DEACTIVATE USER
// ======================================================

router.put(
    '/users/:id/deactivate',
    async (req, res) => {
        try {

            const {
                id,
            } = req.params;


            const user =
                await findUserByAnyId(id);


            if (!user) {
                return res.status(404).json({
                    success: false,
                    message:
                        'User not found.',
                });
            }


            if (isSelf(req, user)) {
                return res.status(400).json({
                    success: false,
                    message:
                        'You cannot deactivate your own admin account.',
                });
            }


            // User.status في MongoDB مفيهوش "inactive"،
            // فالتعطيل بيتسجّل هناك كـ pending وفي Firestore كـ inactive.
            user.status = 'pending';

            await user.save();

            await syncFirestoreStatus(
                user,
                'inactive'
            );


            const safeUser =
                await User.findById(user._id)
                    .select('-password');


            return res.status(200).json({
                success: true,
                message:
                    'User deactivated successfully.',
                user:
                    safeUser,
                data:
                    safeUser,
            });

        } catch (error) {

            console.error(
                '❌ Admin deactivate user error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to deactivate user.',
            });
        }
    }
);


// ======================================================
// DELETE USER (نهائيًا: Firebase Auth + Firestore + Mongo)
// ======================================================
//
// DELETE /api/admin/users/:userId
// (userId = MongoDB _id أو Firebase UID)
//
// - يرفض الحذف لو المستخدم مرتبط بمشاريع، إلا مع ?force=true
// - مع force: بيفك ارتباط المصمم / مصمم العرض من المشاريع
//   (المشاريع اللي createdBy أو assignedCoordinator فيها المستخدم
//    لازم تنقل ملكيتها لمستخدم تاني قبل الحذف)
// - يمسح حساب Firebase Auth ووثيقة Firestore وإشعاراته وحساب Mongo
// ======================================================

router.delete(
    '/users/:userId',
    async (req, res) => {
        try {
            const { userId } = req.params;

            const user = await findUserByAnyId(userId);

            if (!user) {
                return res.status(404).json({
                    success: false,
                    message: 'User not found.',
                });
            }

            if (isSelf(req, user)) {
                return res.status(400).json({
                    success: false,
                    message: 'لا يمكنك حذف حسابك الحالي.',
                });
            }

            // حماية: لو المستخدم مرتبط بمشاريع، الحذف هيسيب مراجع يتيمة
            const linkedProjects = await Project.countDocuments({
                $or: [
                    { createdBy: user._id },
                    { assignedCoordinator: user._id },
                    { assignedDesigner: user._id },
                    { assignedPresenter: user._id },
                ],
            });

            if (linkedProjects > 0 && req.query.force !== 'true') {
                return res.status(409).json({
                    success: false,
                    message: `المستخدم مرتبط بـ ${linkedProjects} مشروع. أزل ارتباطاته أولًا أو استخدم الحذف الإجباري.`,
                    linkedProjects,
                });
            }

            // 1) Firebase Auth (لو الحساب مش موجود نتجاهل الخطأ)
            if (user.firebaseUid) {
                try {
                    await firebaseAdminAuth.deleteUser(user.firebaseUid);
                } catch (err) {
                    if (err.code !== 'auth/user-not-found') throw err;
                }

                // 2) Firestore
                await firebaseAdminDb
                    .collection('users')
                    .doc(user.firebaseUid)
                    .delete();
            }

            // 3) فك الارتباط من المشاريع (في حالة force)
            await Project.updateMany(
                { assignedDesigner: user._id },
                {
                    $set: {
                        assignedDesigner: null,
                        assignedDesignerId: '',
                        assignedDesignerName: '',
                    },
                }
            );

            await Project.updateMany(
                { assignedPresenter: user._id },
                {
                    $set: {
                        assignedPresenter: null,
                        assignedPresenterId: '',
                        assignedPresenterName: '',
                    },
                }
            );

            // 4) إشعاراته
            await Notification.deleteMany({ recipient: user._id });

            // 5) MongoDB
            await User.findByIdAndDelete(user._id);

            return res.status(200).json({
                success: true,
                message: 'تم حذف المستخدم نهائيًا.',
                userId: String(user._id),
            });
        } catch (error) {
            console.error('❌ Admin delete user error:', error);

            return res.status(500).json({
                success: false,
                message: 'تعذر حذف المستخدم.',
            });
        }
    }
);


// ======================================================
// PROJECTS
// ======================================================


// ======================================================
// GET ALL PROJECTS
// ======================================================

router.get(
    '/projects',
    async (req, res) => {
        try {

            const projects =
                await Project.find({})
                    .populate(
                        'createdBy',
                        'name email role'
                    )
                    .populate(
                        'assignedDesigner',
                        'name email role'
                    )
                    .populate(
                        'assignedPresenter',
                        'name email role'
                    )
                    .populate(
                        'assignedCoordinator',
                        'name email role status'
                    )
                    .sort({
                        createdAt: -1,
                    })
                    .lean();


            return res.status(200).json({
                success: true,
                projects,
                data: projects,
            });

        } catch (error) {

            console.error(
                '❌ Admin get projects error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to load projects.',
            });
        }
    }
);


// ======================================================
// GET SINGLE PROJECT
// ======================================================

router.get(
    '/projects/:id',
    async (req, res) => {
        try {

            const {
                id,
            } = req.params;


            if (!isValidObjectId(id)) {
                return res.status(400).json({
                    success: false,
                    message:
                        'Invalid project ID.',
                });
            }


            const project =
                await Project.findById(id)
                    .populate(
                        'createdBy',
                        'name email role'
                    )
                    .populate(
                        'assignedDesigner',
                        'name email role'
                    )
                    .populate(
                        'assignedPresenter',
                        'name email role'
                    )
                    .populate(
                        'assignedCoordinator',
                        'name email role status'
                    );


            if (!project) {
                return res.status(404).json({
                    success: false,
                    message:
                        'Project not found.',
                });
            }


            return res.status(200).json({
                success: true,
                project,
                data: project,
            });

        } catch (error) {

            console.error(
                '❌ Admin get project error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to load project.',
            });
        }
    }
);


// ======================================================
// UPDATE PROJECT
// ======================================================

router.put(
    '/projects/:id',
    async (req, res) => {
        try {

            const {
                id,
            } = req.params;


            if (!isValidObjectId(id)) {
                return res.status(400).json({
                    success: false,
                    message:
                        'Invalid project ID.',
                });
            }


            const project =
                await Project.findById(id);


            if (!project) {
                return res.status(404).json({
                    success: false,
                    message:
                        'Project not found.',
                });
            }


            const updateData =
                buildProjectUpdate(
                    req.body
                );

            // Admin may assign or unassign a project Coordinator.
            // Only active/approved Coordinator accounts are accepted.
            if (req.body.assignedCoordinator !== undefined) {
                const coordinatorId = req.body.assignedCoordinator;

                if (coordinatorId === null || coordinatorId === '') {
                    updateData.assignedCoordinator = null;
                } else {
                    if (!isValidObjectId(coordinatorId)) {
                        return res.status(400).json({
                            success: false,
                            message: 'Invalid Coordinator ID.',
                        });
                    }

                    const coordinator = await User.findOne({
                        _id: coordinatorId,
                        role: 'coordinator',
                        status: { $in: ['active', 'approved'] },
                    }).select('_id');

                    if (!coordinator) {
                        return res.status(400).json({
                            success: false,
                            message: 'Selected Coordinator is not active or approved.',
                        });
                    }

                    updateData.assignedCoordinator = coordinator._id;
                }
            }

            Object.assign(
                project,
                updateData
            );


            await project.save();


            const updatedProject =
                await Project.findById(id)
                    .populate(
                        'createdBy',
                        'name email role'
                    )
                    .populate(
                        'assignedDesigner',
                        'name email role'
                    )
                    .populate(
                        'assignedPresenter',
                        'name email role'
                    )
                    .populate(
                        'assignedCoordinator',
                        'name email role status'
                    );


            return res.status(200).json({
                success: true,
                message:
                    'Project updated successfully.',
                project:
                    updatedProject,
                data:
                    updatedProject,
            });

        } catch (error) {

            console.error(
                '❌ Admin update project error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to update project.',
            });
        }
    }
);


// ======================================================
// DELETE PROJECT
// ======================================================

router.delete(
    '/projects/:id',
    async (req, res) => {
        try {

            const {
                id,
            } = req.params;


            if (!isValidObjectId(id)) {
                return res.status(400).json({
                    success: false,
                    message:
                        'Invalid project ID.',
                });
            }


            const project =
                await Project.findById(id);


            if (!project) {
                return res.status(404).json({
                    success: false,
                    message:
                        'Project not found.',
                });
            }


            await Project.findByIdAndDelete(id);


            return res.status(200).json({
                success: true,
                message:
                    'Project deleted successfully.',
                projectId: id,
            });

        } catch (error) {

            console.error(
                '❌ Admin delete project error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to delete project.',
            });
        }
    }
);


// ======================================================
// DASHBOARD
// ======================================================

router.get(
    '/dashboard',
    async (req, res) => {
        try {

            const [
                totalUsers,
                pendingUsers,
                activeUsers,
                totalProjects,
                completedProjects,
            ] = await Promise.all([
                User.countDocuments({}),

                User.countDocuments({
                    status: 'pending',
                }),

                User.countDocuments({
                    status: {
                        $in: [
                            'active',
                            'approved',
                        ],
                    },
                }),

                Project.countDocuments({}),

                Project.countDocuments({
                    status: 'completed',
                }),
            ]);


            return res.status(200).json({
                success: true,

                stats: {
                    totalUsers,
                    pendingUsers,
                    activeUsers,

                    totalProjects,
                    completedProjects,
                },
            });

        } catch (error) {

            console.error(
                '❌ Admin dashboard error:',
                error
            );

            return res.status(500).json({
                success: false,
                message:
                    'Failed to load dashboard statistics.',
            });
        }
    }
);


module.exports = router;