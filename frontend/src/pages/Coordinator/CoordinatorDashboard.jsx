// frontend/src/pages/Coordinator/CoordinatorDashboard.jsx

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import Navbar from '../../components/shared/Navbar';
import Loading from '../../components/shared/Loading';
import { getCurrentUser, logoutUser } from '../../services/authService';
import {
    getProjects,
    getAvailableCoordinators,
    createProject,
    uploadProjectBrief
} from '../../services/coordinatorService';

const MAX_BRIEF_SIZE = 4 * 1024 * 1024;
const EMPTY_FORM = {
    projectName: '', description: '', startDate: '', deadline: '',
    managerNotes: '', assignedCoordinator: ''
};
const EMPTY_FILTERS = { search: '', status: 'all', assignment: 'all', deadline: 'all' };

const getId = (item) => item?._id || item?.id || item?.mongoId || '';
const getName = (p) => p?.projectName || p?.name || p?.title || 'مشروع بدون اسم';
const isUrl = (v) => /^https?:\/\//i.test(String(v || '').trim());
const isCompleted = (s) => ['completed', 'complete', 'done'].includes(s);
const isInProgress = (s) => ['in-progress', 'in_progress', 'progress'].includes(s);
const time = (v, fallback = 0) => new Date(v || fallback).getTime();
const isOverdue = (p) =>
    Boolean(p?.deadline) && !isCompleted(p?.status) && time(p.deadline) < Date.now();
const hasDesigner = (p) =>
    Boolean(p?.assignedDesigner || p?.assignedDesignerId || getDesignerName(p));
const hasPresenter = (p) =>
    Boolean(p?.assignedPresenter || p?.assignedPresenterId || getPresenterName(p));

const personName = (person, fallback) =>
    (person && typeof person === 'object'
        ? person.name || person.displayName || person.email
        : '') || fallback || '';
const getDesignerName = (p) => personName(p?.assignedDesigner, p?.assignedDesignerName);
const getPresenterName = (p) => personName(p?.assignedPresenter, p?.assignedPresenterName);

const getStatus = (s) => {
    if (isCompleted(s)) return ['مكتمل', 'status-completed'];
    if (isInProgress(s)) return ['جاري التجهيز', 'status-progress'];
    if (s === 'pending') return ['معلق', 'status-pending'];
    return [s || 'غير محدد', 'status-default'];
};

const formatDate = (value) => {
    if (!value) return 'غير محدد';
    const date = new Date(value);
    return Number.isNaN(date.getTime())
        ? String(value)
        : date.toLocaleDateString('ar-EG', { year: 'numeric', month: 'short', day: 'numeric' });
};

const getProgress = (project) => {
    const list = Array.isArray(project?.checkpoints) ? project.checkpoints : [];
    if (!list.length) return 0;
    const done = list.filter((c) => c?.isCompleted || c?.reviewStatus === 'approved').length;
    return Math.round((done / list.length) * 100);
};

export default function CoordinatorDashboard() {
    const navigate = useNavigate();
    const location = useLocation();
    const projectsRef = useRef(null);

    const [user, setUser] = useState(null);
    const [projects, setProjects] = useState([]);
    const [coordinators, setCoordinators] = useState([]);
    const [coordinatorsLoading, setCoordinatorsLoading] = useState(false);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [creating, setCreating] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [fading, setFading] = useState(false);
    const [filters, setFilters] = useState(EMPTY_FILTERS);
    const [sortBy, setSortBy] = useState('newest');
    const [showModal, setShowModal] = useState(false);
    const [form, setForm] = useState(EMPTY_FORM);
    const [briefFile, setBriefFile] = useState(null);

    useEffect(() => {
        let mounted = true;
        (async () => {
            const current = await getCurrentUser();
            if (!mounted) return;
            if (!current || current.role !== 'coordinator') {
                navigate('/login', { replace: true });
                return;
            }
            setUser(current);
        })();
        return () => { mounted = false; };
    }, [navigate]);

    const loadData = useCallback(async (silent = false) => {
        try {
            silent ? setRefreshing(true) : setLoading(true);
            setError('');
            const result = await getProjects();
            setProjects(Array.isArray(result) ? result : []);
        } catch (err) {
            console.error(err);
            if (err?.status === 401 || err?.status === 403) {
                navigate('/login', { replace: true });
                return;
            }
            setError(err?.message || 'حدث خطأ أثناء تحميل المشاريع.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [navigate]);

    useEffect(() => {
        if (user) loadData();
    }, [user, loadData]);

    useEffect(() => {
        if (!success || loading) return undefined;
        setFading(false);
        const fade = setTimeout(() => setFading(true), 2000);
        const hide = setTimeout(() => setSuccess(''), 4000);
        return () => {
            clearTimeout(fade);
            clearTimeout(hide);
        };
    }, [success, loading]);

    const scrollToProjects = useCallback(() => {
        projectsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, []);

    useEffect(() => {
        if (loading || location.hash !== '#projects') return undefined;
        const timer = setTimeout(scrollToProjects, 100);
        return () => clearTimeout(timer);
    }, [loading, location.hash, location.key, scrollToProjects]);

    const stats = [
        ['📁', 'إجمالي المشاريع', projects.length],
        ['🔄', 'جاري التجهيز', projects.filter((p) => isInProgress(p?.status)).length],
        ['✅', 'مكتملة', projects.filter((p) => isCompleted(p?.status)).length],
        ['⏳', 'معلقة', projects.filter((p) => p?.status === 'pending').length],
        ['⚠️', 'متأخرة', projects.filter(isOverdue).length]
    ];

    const filtered = useMemo(() => {
        const query = filters.search.trim().toLowerCase();
        const { status, assignment, deadline } = filters;

        return projects.filter((p) => {
            const text = [
                p?.projectName, p?.name, p?.brief, p?.briefName, p?.description,
                p?.managerNotes, getDesignerName(p), getPresenterName(p)
            ].filter(Boolean).join(' ').toLowerCase();
            const d = hasDesigner(p);
            const pr = hasPresenter(p);

            return (
                text.includes(query) &&
                (status === 'all' ||
                    (status === 'completed' && isCompleted(p?.status)) ||
                    (status === 'in-progress' && isInProgress(p?.status)) ||
                    status === p?.status) &&
                (assignment === 'all' ||
                    (assignment === 'assigned' && (d || pr)) ||
                    (assignment === 'fully-assigned' && d && pr) ||
                    (assignment === 'unassigned' && !d && !pr)) &&
                (deadline === 'all' ||
                    (deadline === 'overdue' && isOverdue(p)) ||
                    (deadline === 'with-deadline' && p?.deadline && !isOverdue(p)) ||
                    (deadline === 'no-deadline' && !p?.deadline))
            );
        }).sort((a, b) => {
            if (sortBy === 'oldest') return time(a?.createdAt) - time(b?.createdAt);
            if (sortBy === 'deadline') {
                return time(a?.deadline, '9999-12-31') - time(b?.deadline, '9999-12-31');
            }
            if (sortBy === 'name') return getName(a).localeCompare(getName(b), 'ar');
            return time(b?.createdAt) - time(a?.createdAt);
        });
    }, [projects, filters, sortBy]);

    const setFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value }));
    const clearFilters = () => setFilters(EMPTY_FILTERS);
    const hasFilters = Object.keys(EMPTY_FILTERS).some((k) => filters[k] !== EMPTY_FILTERS[k]);

    const openModal = async () => {
        setError('');
        setSuccess('');
        setForm(EMPTY_FORM);
        setBriefFile(null);
        setShowModal(true);
        setCoordinatorsLoading(true);
        try {
            const result = await getAvailableCoordinators();
            setCoordinators(Array.isArray(result) ? result : []);
        } catch (err) {
            setCoordinators([]);
            setError(err?.message || 'تعذر تحميل قائمة المسؤولين.');
        } finally {
            setCoordinatorsLoading(false);
        }
    };
    const closeModal = () => {
        if (!creating) setShowModal(false);
    };
    const handleChange = ({ target }) =>
        setForm((f) => ({ ...f, [target.name]: target.value }));

    const handleFile = (event) => {
        const file = event.target.files?.[0] || null;
        if (file && file.size > MAX_BRIEF_SIZE) {
            setError('حجم الملف كبير جدًا، الحد الأقصى 4MB.');
            event.target.value = '';
            setBriefFile(null);
            return;
        }
        setError('');
        setBriefFile(file);
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        if (!form.projectName.trim()) return setError('اسم المشروع مطلوب.');
        if (!form.assignedCoordinator) return setError('اختار الـ Coordinator المسؤول عن المشروع.');

        try {
            setCreating(true);
            setError('');
            const upload = briefFile
                ? await uploadProjectBrief(briefFile)
                : { url: '', fileName: '' };
            await createProject({
                ...form,
                projectName: form.projectName.trim(),
                brief: upload.url,
                briefName: upload.fileName
            });
            setShowModal(false);
            setSuccess('تم إنشاء المشروع بنجاح.');
            await loadData(true);
        } catch (err) {
            console.error(err);
            setError(err?.message || 'تعذر إنشاء المشروع.');
        } finally {
            setCreating(false);
        }
    };

    const openProject = (id) => id && navigate(`/coordinator/projects/${id}`);

    const handleLogout = async () => {
        try {
            await logoutUser();
        } finally {
            navigate('/login', { replace: true });
        }
    };

    if (!user || loading) return <Loading fullScreen message="Coordinator..." />;

    const selects = [
        ['status', [['all', 'كل الحالات'], ['in-progress', 'جاري التجهيز'], ['pending', 'معلقة'], ['completed', 'مكتملة']]],
        ['assignment', [['all', 'كل التعيينات'], ['assigned', 'به Assignment'], ['fully-assigned', 'Designer + Presentation'], ['unassigned', 'بدون Assignment']]],
        ['deadline', [['all', 'كل المواعيد'], ['with-deadline', 'بها Deadline'], ['overdue', 'متأخرة'], ['no-deadline', 'بدون Deadline']]]
    ];

    return (
        <div className="coordinator-dashboard">
            <Navbar user={user} onLogout={handleLogout} title="OSTUDIO" />

            <main className="dashboard-container">
                <div className="header-actions">
                    <button className="btn" disabled={refreshing} onClick={() => loadData(true)}>
                        {refreshing ? 'جاري التحديث...' : 'تحديث'}
                    </button>
                    <button className="btn dark" onClick={openModal}>+ مشروع جديد</button>
                </div>

                {error && (
                    <div className="alert">
                        <span>⚠️</span>
                        <div>{error}</div>
                        <button className="plain" onClick={() => setError('')}>×</button>
                    </div>
                )}

                <section className="stats-grid">
                    {stats.map(([icon, label, value]) => (
                        <div className="stat-card" key={label}>
                            <div className="icon">{icon}</div>
                            <div><span>{label}</span><strong>{value}</strong></div>
                        </div>
                    ))}
                </section>

                <section className="quick-actions">
                    <button onClick={() => { clearFilters(); scrollToProjects(); }}>
                        <span className="icon">📁</span><strong>كل المشاريع</strong><b>↓</b>
                    </button>
                    <button onClick={() => { setFilters({ ...EMPTY_FILTERS, assignment: 'assigned' }); scrollToProjects(); }}>
                        <span className="icon">🎨</span><strong>التعيينات</strong><b>↓</b>
                    </button>
                </section>

                <section id="projects" ref={projectsRef} className="projects-section">
                    <h2>كل المشاريع</h2>

                    <div className="search-box">
                        <span>🔎</span>
                        <input
                            placeholder="ابحث باسم المشروع أو الـ Brief أو المصمم..."
                            value={filters.search}
                            onChange={(e) => setFilter('search', e.target.value)}
                        />
                        {filters.search && (
                            <button className="plain" onClick={() => setFilter('search', '')}>×</button>
                        )}
                    </div>

                    <div className="filter-row">
                        {selects.map(([key, options]) => (
                            <select key={key} value={filters[key]} onChange={(e) => setFilter(key, e.target.value)}>
                                {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                            </select>
                        ))}
                        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                            <option value="newest">الأحدث أولاً</option>
                            <option value="oldest">الأقدم أولاً</option>
                            <option value="deadline">أقرب Deadline</option>
                            <option value="name">الاسم</option>
                        </select>
                    </div>

                    <div className="results-header">
                        <span><strong>{filtered.length}</strong> مشروع ظاهر</span>
                        {hasFilters && <button className="plain" onClick={clearFilters}>مسح الفلاتر</button>}
                    </div>

                    {filtered.length === 0 ? (
                        <div className="empty-state">
                            <div className="icon">📁</div>
                            <h3>لا توجد مشاريع</h3>
                            <p>{projects.length ? 'لا توجد مشاريع تطابق البحث أو الفلتر الحالي.' : 'لم يتم إنشاء أي مشروع حتى الآن.'}</p>
                            <button className="btn dark" onClick={projects.length ? clearFilters : openModal}>
                                {projects.length ? 'عرض كل المشاريع' : '+ إنشاء أول مشروع'}
                            </button>
                        </div>
                    ) : (
                        <div className="projects-grid">
                            {filtered.map((p) => {
                                const [label, statusClass] = getStatus(p?.status);
                                const progress = getProgress(p);
                                const briefUrl = [p?.briefFileUrl || p?.brief].find(isUrl);
                                const description = p?.description || p?.managerNotes ||
                                    (p?.brief && !isUrl(p.brief) ? p.brief : '');

                                return (
                                    <article key={getId(p)} className="project-card" onClick={() => openProject(getId(p))}>
                                        <div className={`status-badge ${statusClass}`}>{label}</div>
                                        <div className="title-row">
                                            <div className="icon">📁</div>
                                            <h3>{getName(p)}</h3>
                                        </div>
                                        {description && <p className="description">{description}</p>}
                                        <div className="project-info">
                                            <div><span>البداية</span><strong>{formatDate(p?.startDate)}</strong></div>
                                            <div>
                                                <span>Deadline</span>
                                                <strong className={isOverdue(p) ? 'overdue' : ''}>{formatDate(p?.deadline)}</strong>
                                            </div>
                                        </div>
                                        <div className="progress-label"><span>Checkpoints</span><strong>{progress}%</strong></div>
                                        <div className="progress-track">
                                            <div className="progress-fill" style={{ width: `${progress}%` }} />
                                        </div>
                                        {briefUrl && (
                                            <a className="brief-link" href={briefUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>
                                                📎 {p?.briefName || 'فتح البريف'}
                                            </a>
                                        )}
                                        <div className="card-footer"><span>فتح التفاصيل</span><b>←</b></div>
                                    </article>
                                );
                            })}
                        </div>
                    )}
                </section>
            </main>

            {success && (
                <div className={`success-toast ${fading ? 'fading' : ''}`} role="status">
                    <span>✓</span>
                    <div>{success}</div>
                    <button className="plain" onClick={() => setSuccess('')}>×</button>
                </div>
            )}

            {showModal && (
                <div className="modal-overlay" onMouseDown={closeModal}>
                    <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
                        <button className="close" disabled={creating} onClick={closeModal}>×</button>
                        <form onSubmit={handleSubmit}>
                            <fieldset disabled={creating}>
                                <label>اسم المشروع
                                    <input name="projectName" value={form.projectName} onChange={handleChange} placeholder="اكتب اسم المشروع" required />
                                </label>
                                <label>Brief
                                    <input type="file" onChange={handleFile} />
                                    <small>أي نوع ملف - الحد الأقصى 4MB</small>
                                </label>
                                <label>وصف المشروع
                                    <textarea name="description" rows={4} value={form.description} onChange={handleChange} placeholder="اكتب وصف المشروع..." />
                                </label>
                                <div className="form-grid">
                                    <label>تاريخ البداية
                                        <input type="date" name="startDate" value={form.startDate} onChange={handleChange} />
                                    </label>
                                    <label>موعد التسليم
                                        <input type="date" name="deadline" value={form.deadline} onChange={handleChange} />
                                    </label>
                                </div>
                                <label>ملاحظات
                                    <textarea name="managerNotes" rows={4} value={form.managerNotes} onChange={handleChange} placeholder="أي ملاحظات خاصة بالمشروع" />
                                </label>
                                <label>Coordinator
                                    <select name="assignedCoordinator" value={form.assignedCoordinator} onChange={handleChange} required>
                                        <option value="">
                                            {coordinatorsLoading ? 'جاري تحميل Coordinators...'
                                                : coordinators.length ? 'اختر الـ Coordinator' : 'لا يوجد Coordinators متاحين'}
                                        </option>
                                        {coordinators.map((c) => (
                                            <option key={getId(c)} value={getId(c)}>
                                                {c.name || c.email || getId(c)}{c.email ? ` — ${c.email}` : ''}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <div className="modal-actions">
                                    <button type="submit" className="btn dark">{creating ? 'جاري الإنشاء...' : 'إنشاء المشروع'}</button>
                                    <button type="button" className="btn" onClick={closeModal}>إلغاء</button>
                                </div>
                            </fieldset>
                        </form>
                    </div>
                </div>
            )}

            <style>{`
                * { box-sizing: border-box; }
                .coordinator-dashboard { min-height: 100vh; background: #f5f7fb; color: #172033; direction: rtl; }
                .coordinator-dashboard button, .coordinator-dashboard input, .coordinator-dashboard select, .coordinator-dashboard textarea { font-family: inherit; }
                .dashboard-container { width: min(1440px, calc(100% - 48px)); margin: 0 auto; padding: 110px 0 60px; }
                .header-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 9px; direction: ltr; margin-bottom: 25px; }
                .header-actions { justify-content: flex-start; }
                .btn { border: 1px solid #e2e8f0; border-radius: 10px; padding: 10px 15px; background: #fff; color: #334155; font-size: 11px; font-weight: 900; cursor: pointer; }
                .btn.dark { background: #111827; border-color: #111827; color: #fff; }
                .coordinator-dashboard button:disabled { opacity: .55; cursor: not-allowed; }
                .plain { border: 0; background: transparent; color: inherit; cursor: pointer; font-size: 14px; }
                .alert { display: flex; align-items: center; gap: 10px; padding: 13px 15px; border-radius: 12px; margin-bottom: 16px; font-size: 12px; background: #fff1f2; border: 1px solid #fecdd3; color: #9f1239; }
                .alert > div, .success-toast > div { flex: 1; }
                .success-toast { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); z-index: 10000; width: min(560px, calc(100% - 40px)); display: flex; align-items: center; gap: 10px; padding: 13px 15px; border-radius: 12px; background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; font-size: 12px; box-shadow: 0 18px 50px rgba(15,23,42,.18); transition: opacity 2s ease; }
                .success-toast.fading { opacity: 0; pointer-events: none; }
                .stats-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 13px; margin-bottom: 20px; }
                .stat-card { display: flex; align-items: center; gap: 12px; min-width: 0; background: #fff; border: 1px solid #e8edf4; border-radius: 15px; padding: 16px; box-shadow: 0 6px 22px rgba(15,23,42,.035); }
                .icon { width: 42px; height: 42px; flex-shrink: 0; border-radius: 12px; background: #f1f5f9; display: flex; align-items: center; justify-content: center; font-size: 18px; }
                .stat-card span { display: block; color: #64748b; font-size: 9px; margin-bottom: 5px; white-space: nowrap; }
                .stat-card strong { font-size: 21px; font-weight: 900; color: #111827; }
                .quick-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 13px; margin-bottom: 25px; }
                .quick-actions button { display: flex; align-items: center; gap: 12px; border: 1px solid #e8edf4; background: #fff; border-radius: 15px; padding: 15px; cursor: pointer; text-align: right; }
                .quick-actions button:hover { transform: translateY(-2px); box-shadow: 0 12px 28px rgba(15,23,42,.07); }
                .quick-actions strong { flex: 1; font-size: 12px; color: #1e293b; }
                .quick-actions b { color: #94a3b8; font-size: 17px; }
                .projects-section { scroll-margin-top: 90px; background: #fff; border: 1px solid #e8edf4; border-radius: 18px; padding: 20px; }
                .projects-section h2 { margin: 0 0 15px; font-size: 18px; font-weight: 900; color: #111827; }
                .search-box { display: flex; align-items: center; gap: 8px; height: 41px; border: 1px solid #e2e8f0; border-radius: 9px; padding: 0 11px; margin-bottom: 10px; }
                .search-box input { flex: 1; min-width: 0; border: 0; outline: 0; font-size: 11px; }
                .filter-row { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin-bottom: 15px; }
                .filter-row select { width: 100%; height: 41px; border: 1px solid #e2e8f0; border-radius: 9px; background: #fff; color: #475569; padding: 0 10px; font-size: 10px; }
                .results-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; color: #64748b; font-size: 11px; }
                .results-header strong { color: #334155; font-size: 16px; }
                .projects-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 13px; }
                .project-card { border: 1px solid #e8edf4; border-radius: 15px; padding: 16px; cursor: pointer; transition: .2s ease; }
                .project-card:hover { transform: translateY(-3px); border-color: #cbd5e1; box-shadow: 0 14px 30px rgba(15,23,42,.07); }
                .status-badge { margin-bottom: 14px; padding: 9px 12px; border-radius: 9px; font-size: 12px; font-weight: 900; text-align: center; }
                .status-completed { background: #dcfce7; color: #166534; }
                .status-progress { background: #dbeafe; color: #1d4ed8; }
                .status-pending { background: #fef3c7; color: #92400e; }
                .status-default { background: #f1f5f9; color: #475569; }
                .title-row { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
                .title-row h3 { flex: 1; min-width: 0; margin: 0; font-size: 15px; font-weight: 900; color: #111827; }
                .description { height: 36px; margin: 0 0 13px; color: #64748b; font-size: 10px; line-height: 1.8; overflow: hidden; }
                .project-info { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; border-top: 1px solid #eef2f7; padding-top: 12px; }
                .project-info span { display: block; color: #94a3b8; font-size: 8px; margin-bottom: 4px; }
                .project-info strong { font-size: 9px; color: #475569; }
                .project-info strong.overdue { color: #be123c; }
                .progress-label { display: flex; justify-content: space-between; margin: 13px 0 5px; font-size: 8px; color: #94a3b8; }
                .progress-track { height: 5px; overflow: hidden; border-radius: 999px; background: #e2e8f0; }
                .progress-fill { height: 100%; background: #334155; }
                .brief-link { display: block; margin-top: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #1d4ed8; font-size: 10px; font-weight: 800; text-decoration: none; }
                .card-footer { display: flex; justify-content: space-between; align-items: center; border-top: 1px solid #eef2f7; padding-top: 12px; margin-top: 13px; color: #475569; font-size: 13px; font-weight: 900; }
                .card-footer b { font-size: 22px; line-height: 1; }
                .empty-state { text-align: center; border: 1px dashed #dbe3ed; border-radius: 15px; padding: 55px 20px; }
                .empty-state .icon { margin: 0 auto 13px; }
                .empty-state p { color: #94a3b8; font-size: 11px; }
                .modal-overlay { position: fixed; inset: 0; z-index: 9999; background: rgba(15,23,42,.48); display: flex; align-items: center; justify-content: center; padding: 20px; }
                .modal { width: min(650px, 100%); max-height: calc(100vh - 40px); overflow-y: auto; background: #fff; border-radius: 18px; padding: 22px; box-shadow: 0 25px 70px rgba(15,23,42,.25); }
                .close { width: 32px; height: 32px; border: 0; border-radius: 8px; background: #f1f5f9; color: #64748b; font-size: 20px; cursor: pointer; margin-bottom: 20px; }
                .modal fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
                .modal label { display: flex; flex-direction: column; gap: 7px; margin-bottom: 14px; min-width: 0; color: #475569; font-size: 10px; font-weight: 900; }
                .modal input, .modal select, .modal textarea { width: 100%; border: 1px solid #dfe6ef; border-radius: 9px; padding: 11px 12px; background: #fff; color: #334155; font-size: 11px; }
                .modal textarea { resize: vertical; line-height: 1.7; }
                .modal small { color: #94a3b8; font-weight: 400; }
                .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 13px; }
                .modal-actions { display: flex; justify-content: space-between; margin-top: 20px; }
                @media (max-width: 1200px) { .projects-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
                @media (max-width: 850px) {
                    .dashboard-container { width: calc(100% - 24px); padding-top: 95px; }
                    .quick-actions { grid-template-columns: 1fr; }
                    .filter-row { grid-template-columns: 1fr 1fr; }
                    .stats-grid { gap: 8px; }
                    .stat-card { gap: 8px; padding: 12px 9px; }
                }
                @media (max-width: 600px) {
                    .stats-grid { grid-template-columns: 1fr 1fr; }
                    .stat-card:last-child { grid-column: 1 / -1; }
                    .projects-grid, .filter-row, .form-grid { grid-template-columns: 1fr; }
                }
                @media (max-width: 400px) { .stats-grid { grid-template-columns: 1fr; } }
            `}</style>
        </div>
    );
}