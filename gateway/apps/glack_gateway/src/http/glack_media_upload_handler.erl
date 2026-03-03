-module(glack_media_upload_handler).

-include("glack.hrl").

-export([init/2]).

-define(MAX_MEDIA_BYTES, 1073741824).

init(Req, State) ->
    Method = cowboy_req:method(Req),
    Req2 = handle(Method, Req),
    {ok, Req2, State}.

%% POST /api/upload/media - Multipart file upload
handle(<<"POST">>, Req) ->
    case glack_auth:require_auth(Req, fun(User) -> {ok, User} end) of
        {ok, _User} ->
            try
                upload_media(Req)
            catch
                throw:{error, Msg, Req3} ->
                    glack_json:error_reply(400, <<"INVALID_REQUEST">>, Msg, Req3);
                _:_ ->
                    glack_json:error_reply(500, <<"SERVER_ERROR">>, <<"Upload failed">>, Req)
            end;
        {error, _, Req2} ->
            glack_json:error_reply(401, <<"UNAUTHORIZED">>, <<"Not authenticated">>, Req2)
    end;

handle(_, Req) ->
    glack_json:error_reply(405, <<"METHOD_NOT_ALLOWED">>, <<"Method not allowed">>, Req).

upload_media(Req) ->
    {FileData, Filename, ReqFinal} = read_multipart(Req, undefined, undefined),
    case {FileData, Filename} of
        {undefined, _} ->
            throw({error, <<"Missing media file">>, ReqFinal});
        {_, undefined} ->
            throw({error, <<"Missing filename">>, ReqFinal});
        _ ->
            ok
    end,

    case byte_size(FileData) > ?MAX_MEDIA_BYTES of
        true -> throw({error, <<"File too large (max 1GB)">>, ReqFinal});
        false -> ok
    end,

    Ext = normalize_ext(filename:extension(binary_to_list(Filename))),
    case is_allowed_ext(Ext) of
        false -> throw({error, <<"Unsupported media type">>, ReqFinal});
        true -> ok
    end,

    Id = glack_uuid:generate(),
    SaveName = <<Id/binary, (list_to_binary(Ext))/binary>>,
    SaveDir = "./data/uploads/media",
    filelib:ensure_dir(SaveDir ++ "/"),
    ok = file:write_file(SaveDir ++ "/" ++ binary_to_list(SaveName), FileData),

    MediaUrl = <<"/uploads/media/", SaveName/binary>>,
    MediaType = case is_image_ext(Ext) of
        true -> <<"image">>;
        false ->
            case is_video_ext(Ext) of
                true -> <<"video">>;
                false -> <<"file">>
            end
    end,

    glack_json:reply(201, #{
        media_url => MediaUrl,
        media_type => MediaType
    }, ReqFinal).

read_multipart(Req, FileData, Filename) ->
    case cowboy_req:read_part(Req) of
        {ok, Headers, Req2} ->
            case cow_multipart:form_data(Headers) of
                {file, <<"file">>, Fname, _ContentType} ->
                    {ok, Body, Req3} = cowboy_req:read_part_body(Req2, #{length => ?MAX_MEDIA_BYTES}),
                    read_multipart(Req3, Body, Fname);
                _ ->
                    {ok, _Body, Req3} = cowboy_req:read_part_body(Req2),
                    read_multipart(Req3, FileData, Filename)
            end;
        {done, Req2} ->
            {FileData, Filename, Req2}
    end.

normalize_ext(Ext) ->
    string:lowercase(Ext).

is_allowed_ext(Ext) ->
    is_image_ext(Ext) orelse is_video_ext(Ext).

is_image_ext(Ext) ->
    lists:member(Ext, [".png", ".jpg", ".jpeg", ".gif", ".webp", ".avif"]).

is_video_ext(Ext) ->
    lists:member(Ext, [".mp4", ".webm", ".ogg", ".mov", ".m4v"]).
