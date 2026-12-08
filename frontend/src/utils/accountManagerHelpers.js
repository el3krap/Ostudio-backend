// frontend/src/utils/accountManagerHelpers.js
// دوال مشتركة بين صفحات Account Manager

/* =========================================================
   Status
========================================================= */

export const COMPLETED_STATUSES = ['completed', 'complete', 'done'];

export function isCompletedStatus(status) {
    return COMPLETED_STATUSES.includes(status);
}

export function getStatusLabel(status) {
    if (isCompletedStatus(status)) return 'مكتمل';
    if (status === 'pending') return 'معلق';
    return 'جاري التجهيز';
}

/** Returns: 'completed' | 'pending' | 'in-progress' */
export function getStatusClass(status) {
    if (isCompletedStatus(status)) return 'completed';
    if (status === 'pending') return 'pending';
    return 'in-progress';
}

/* =========================================================
   Dates
========================================================= */

export function formatDate(value, month = 'short') {
    if (!value) return 'غير محدد';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return 'غير محدد';

    return date.toLocaleDateString('ar-EG', {
        year: 'numeric',
        month,
        day: 'numeric'
    });
}

export function formatDateForInput(value) {
    if (!value) return '';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return '';

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
}

/* =========================================================
   Brief
========================================================= */

export function isUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim());
}

/**
 * يفصل نص الـ Brief عن رابط الملف.
 * لو المستخدم رفع ملف بدون نص، الـ backend قد يحفظ الرابط داخل brief،
 * وهذه الدالة تمنع ظهور الرابط كنص.
 *
 * Returns: { url, text, fileName }
 */
export function getBriefInfo(project) {
    const brief = String(project?.brief || '').trim();

    const url =
        project?.briefFileUrl ||
        (isUrl(brief) ? brief : '');

    const text = isUrl(brief)
        ? ''
        : (brief || project?.briefName || '');

    const fileName =
        project?.briefFileName ||
        project?.briefName ||
        '';

    return { url, text, fileName };
}

/** وصف مناسب للعرض في الكروت (لا يعرض الروابط). */
export function getProjectSummary(project) {
    return (
        project?.description ||
        getBriefInfo(project).text ||
        'لا يوجد وصف للمشروع.'
    );
}

/* =========================================================
   Checkpoints
========================================================= */

export function isCheckpointDone(checkpoint) {
    return (
        Boolean(checkpoint?.isCompleted) ||
        checkpoint?.status === 'approved'
    );
}

export function getCheckpointStats(project) {
    const list = Array.isArray(project?.checkpoints)
        ? project.checkpoints
        : [];

    const done = list.filter(isCheckpointDone).length;
    const total = list.length;

    return {
        done,
        total,
        percent: total ? Math.round((done / total) * 100) : 0
    };
}

/* =========================================================
   People
========================================================= */

function personName(person) {
    if (!person || typeof person !== 'object') return '';

    return (
        person.name ||
        person.displayName ||
        person.email ||
        ''
    );
}

/**
 * اسم الـ Coordinator المسؤول.
 * لو الـ backend رجّع ID فقط، نبحث عنه في قائمة coordinators (إن وُجدت).
 */
export function getCoordinatorName(project, coordinators = []) {
    const assigned = project?.assignedCoordinator;

    const direct = personName(assigned);
    if (direct) return direct;

    if (project?.assignedCoordinatorName) {
        return project.assignedCoordinatorName;
    }

    const id =
        (typeof assigned === 'string' ? assigned : '') ||
        assigned?._id ||
        assigned?.id ||
        project?.assignedCoordinatorId ||
        project?.coordinatorId ||
        '';

    if (id && Array.isArray(coordinators)) {
        const found = coordinators.find(
            (item) =>
                item?._id === id ||
                item?.id === id ||
                item?.uid === id
        );

        const name = personName(found);
        if (name) return name;
    }

    return 'غير محدد';
}

export function getDesignerName(project) {
    return (
        project?.assignedDesignerName ||
        personName(project?.assignedDesigner) ||
        ''
    );
}

export function getPresenterName(project) {
    return (
        project?.assignedPresenterName ||
        personName(project?.assignedPresenter) ||
        ''
    );
}
