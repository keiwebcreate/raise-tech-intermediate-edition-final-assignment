module Api
  # 記事の下書きの API（article.md 7.1）。どの道でも本人の user_id で絞る（他人のものは 404）。判断はサービスに書く
  class ArticleDraftsController < ApplicationController
    include SentAttributes

    wrap_parameters false

    def index
      drafts = own_drafts.order(updated_at: :desc, id: :desc)
      render json: { items: ArticleDraftSummaryResource.new(drafts).to_h }
    end

    def show
      render_draft(own_drafts.find_by(id: params[:id]) || raise(ApiError.draft_not_found))
    end

    def create
      render_draft(ArticleDraftSaver.create(user: current_user, attributes: draft_attributes), status: :created)
    end

    def update
      draft = ArticleDraftSaver.update(user: current_user, draft_id: params[:id], attributes: draft_attributes)
      render_draft(draft)
    end

    def destroy
      ArticleDraftRemover.call(user: current_user, draft_id: params[:id])
      head :no_content
    end

    private

    def own_drafts
      ArticleDraft.where(user_id: current_user.id)
    end

    def draft_attributes
      sent_attributes(:title, :header_image_key, :blocks, :group_id, :book_id)
    end

    def render_draft(draft, status: :ok)
      render json: ArticleDraftResource.new(draft).serialize, status: status
    end
  end
end
